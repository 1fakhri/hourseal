// Turns confirmed review fields into a playbook's concrete output. Pure: no I/O, nothing is filed.
// A value that is not there renders as NOT_FOUND and the line/field/letter is flagged `missing`; we never invent one.
import { formatMoney, parseTime } from "@/lib/checks/crossChecks";
import type { FieldKey, ReviewField } from "@/lib/review/buildFields";
import { deadline } from "./deadlines";
import type {
  CaseMeta,
  FormField,
  FormStep,
  Playbook,
  RenderedField,
  RenderedForm,
  RenderedLine,
  RenderedPlaybook,
  Template,
} from "./types";

export const NOT_FOUND = "Not found — check your receipt";

const KEYS = new Set<string>([
  "payment.amount", "payment.time", "payment.ref", "suspect.upi", "suspect.account", "suspect.bank",
  "suspect.phone", "suspect.name", "victim.account", "victim.bank", "scam.type", "scam.narrative", "scam.timeline", "receipt.dropped",
] satisfies FieldKey[]);
// AI-written free text: it reaches a letter or a form only as the user confirmed or edited it.
const AI_TEXT = new Set<string>(["scam.narrative", "scam.timeline"] satisfies FieldKey[]);
const TOKEN = /(?<!\{)\{([A-Za-z][A-Za-z.]*)(\*)?(?:\|([a-z]+))?\}(?!\})/g;
const PAY_SCOPED_LINE = /\{(?:payment\.ref|suspect\.payee)/;

// One payment, assembled from the payment.* fields that share a payIdx (or, without it, an occurrence index).
type Pay = { idx: number; amount?: ReviewField; time?: ReviewField; ref?: ReviewField };
type Ctx = {
  by: Map<string, ReviewField[]>;
  meta: CaseMeta;
  pays: Pay[];
  suspects: ReviewField[]; // UPI + account fields, in field order
  accounts: ReviewField[];
  exact: boolean; // every payment is tied to its recipient through payIdxs
  acct?: { f: ReviewField; i: number }; // account-scoped form
  pay?: Pay; // payment-scoped rendering
  inline?: boolean; // letters: notes go inline in the text
  hasTimelineField?: boolean; // the review built a chronology field (confirmed or not)
};
type Acc = { notes: string[]; missing: boolean };

const blank = (f?: ReviewField): boolean => !f || f.value.trim() === "";

// ---- time ----
function parts(ms: number, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.day} ${p.month} ${p.year}`,
    clock: `${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`,
  };
}
function fmtTime(value: string, meta: CaseMeta, style: "full" | "clock"): string {
  const ms = parseTime(value, meta.tz);
  if (ms === null) return value;
  const t = parts(ms, meta.tz);
  if (style === "full") return `${t.date}, ${t.clock}`;
  const opened = parseTime(meta.openedAt, meta.tz);
  const today = opened !== null && parts(opened, meta.tz).date === t.date;
  return `${t.clock} ${today ? "today" : `on ${t.date}`}`;
}
/** The chronology as letters and forms carry it: one "20 Nov 2026, 9:41 PM: summary" line per event. */
export const chronologyText = (events: Array<{ at: string; summary: string }>, tz: string): string =>
  events.map((e) => `${fmtTime(e.at, { tz } as CaseMeta, "full")}: ${e.summary}`).join("\n");
const fmtTimeline = (meta: CaseMeta): string => chronologyText(meta.timeline ?? [], meta.tz);

// ---- payments, payees, accounts ----
function buildPays(by: Map<string, ReviewField[]>): Pay[] {
  const m = new Map<number, Pay>();
  for (const [key, slot] of [["payment.amount", "amount"], ["payment.time", "time"], ["payment.ref", "ref"]] as const) {
    (by.get(key) ?? []).forEach((f, n) => {
      const idx = f.payIdx ?? n;
      m.set(idx, { ...(m.get(idx) ?? { idx }), [slot]: f });
    });
  }
  return [...m.values()].sort((a, b) => a.idx - b.idx);
}

function payeesOf(ctx: Ctx, pay: Pay): { list: ReviewField[]; guess: boolean } {
  if (ctx.exact) return { list: ctx.suspects.filter((s) => s.payIdxs?.includes(pay.idx)), guess: false };
  const n = ctx.pays.length;
  if (n === 1 || ctx.suspects.length === 1) return { list: ctx.suspects, guess: false };
  if (ctx.suspects.length === n) return { list: [ctx.suspects[ctx.pays.indexOf(pay)]], guess: true };
  return { list: ctx.suspects, guess: true };
}
function payeeText(list: ReviewField[], style: "prose" | "raw"): string {
  const upis = list.filter((f) => f.key === "suspect.upi");
  const accs = list.filter((f) => f.key === "suspect.account");
  if (style === "raw") return [...upis, ...accs].map((f) => f.value).join(", ");
  return [...upis.map((f) => `UPI ID ${f.value}`), ...accs.map((f) => `account ${f.value}`)].join(" / ");
}

function acctPays(ctx: Ctx): { pays: Pay[]; guess: boolean } {
  const a = ctx.acct!;
  if (ctx.exact) return { pays: ctx.pays.filter((p) => a.f.payIdxs?.includes(p.idx)), guess: false };
  if (ctx.accounts.length === 1) return { pays: ctx.pays, guess: false };
  if (ctx.accounts.length === ctx.pays.length) return { pays: [ctx.pays[a.i]], guess: true };
  return { pays: [], guess: true };
}

const sameSource = (a: ReviewField["source"], b: ReviewField["source"]) =>
  (a.kind === "chat" && b.kind === "chat" && a.messageId === b.messageId) ||
  (a.kind === "receipt" && b.kind === "receipt" && a.fileId === b.fileId);

/** Holder name / bank for the current account: same source first, then a lone value, then index-pair (flagged). Never another account's value. */
function assoc(ctx: Ctx, key: string): { f?: ReviewField; guess: boolean; ambiguous?: boolean } {
  const list = ctx.by.get(key) ?? [];
  const a = ctx.acct!;
  const same = list.filter((f) => sameSource(f.source, a.f.source));
  // same-source match only when exactly one account has that source too
  const accountsHere = ctx.accounts.filter((x) => sameSource(x.source, a.f.source)).length;
  if (same.length === 1 && accountsHere === 1) return { f: same[0], guess: false };
  if (ctx.accounts.length === 1 && list.length === 1) return { f: list[0], guess: false };
  if (list.length > 1 && list.length === ctx.accounts.length) return { f: list[a.i], guess: true };
  return { guess: false, ambiguous: list.length > 0 };
}

function pickG(ctx: Ctx, key: string): { list: ReviewField[]; guess: boolean; ambiguous?: boolean } {
  let list: ReviewField[];
  let guess = false;
  let ambiguous = false;
  if (ctx.acct && key === "suspect.account") list = [ctx.acct.f];
  else if (ctx.acct && (key === "suspect.name" || key === "suspect.bank")) {
    const r = assoc(ctx, key);
    list = r.f ? [r.f] : [];
    guess = r.guess;
    ambiguous = !!r.ambiguous;
  } else if (ctx.pay && key.startsWith("payment.")) {
    const f = ctx.pay[key.slice(8) as "amount" | "time" | "ref"];
    list = f ? [f] : [];
  } else list = ctx.by.get(key) ?? [];
  return { list: list.filter((f) => f.value.trim() !== ""), guess, ambiguous };
}

// ---- values ----
const money = (v: string, ctx: Ctx) => formatMoney(v, ctx.meta.country);
const show = (f: ReviewField, ctx: Ctx, fmt?: string): string => {
  if (f.key === "payment.amount") return money(f.value, ctx);
  if (f.key === "payment.time") return fmtTime(f.value, ctx.meta, fmt === "clock" ? "clock" : "full");
  return f.value;
};
const unresolved = (f?: ReviewField) => !!f && f.status === "mismatch" && !f.confirmed;
const noteOf = (f: ReviewField): string =>
  f.key.startsWith("payment.")
    ? `Using the receipt value. ${f.reason ?? ""}`.trim()
    : `Not yet resolved. ${f.reason ?? ""}`.trim();
const inlineNote = (f: ReviewField, ctx: Ctx): string =>
  ctx.inline && unresolved(f) && f.reason ? ` (${f.reason} — please check)` : "";

function sumCents(pays: Pay[]): number | null {
  let total = 0;
  for (const p of pays) {
    const m = blank(p.amount) ? null : /^(\d+)(?:\.(\d{1,2}))?$/.exec(p.amount!.value.trim());
    if (!m) return null;
    total += Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  }
  return total;
}
const totalText = (ctx: Ctx): string | null => {
  const c = ctx.pays.length ? sumCents(ctx.pays) : null;
  return c === null ? null : money((c / 100).toFixed(2), ctx);
};

function rowText(ctx: Ctx, pay: Pay, k: number, style: string | undefined, acc: Acc): string {
  const id = style === "id";
  const part = (f: ReviewField | undefined, optional = false): string => {
    if (blank(f)) {
      if (!optional) acc.missing = true;
      return optional ? "" : NOT_FOUND;
    }
    if (unresolved(f)) acc.notes.push(noteOf(f!));
    return show(f!, ctx) + inlineNote(f!, ctx);
  };
  const amount = part(pay.amount);
  const time = part(pay.time);
  const ref = part(pay.ref, id);
  const py = payeesOf(ctx, pay);
  let payee = py.list.length ? payeeText(py.list, "prose") : "";
  if (!payee) {
    acc.missing = true;
    payee = NOT_FOUND;
  } else if (py.guess && ctx.suspects.length > 1) payee += " (please check the payee)";
  return id
    ? `${k}. Nominal ${amount}, waktu ${time}${ref ? `, nomor referensi ${ref}` : ""}, ke ${payee}`
    : `${k}. ${amount} on ${time}, transaction ID / UTR ${ref}, paid to ${payee}`;
}

function token(name: string, star: boolean, fmt: string | undefined, ctx: Ctx, acc: Acc): string | null {
  if (name === "meta.reporter")
    return ctx.meta.role === "family"
      ? "Tidak, saya mewakili korban (No, I am reporting for the victim)"
      : "Ya, saya korban (Yes, I am the victim)";
  if (name === "meta.relation") return ctx.meta.role === "family" ? "Keluarga (Family)" : "Not needed: you are the victim";
  if (name === "meta.today") {
    const ms = parseTime(ctx.meta.openedAt, ctx.meta.tz);
    return ms === null ? null : parts(ms, ctx.meta.tz).date;
  }
  if (name === "meta.timeline") {
    // the reviewed chronology when the review has one (only once confirmed: unconfirmed AI text is filtered out)
    if (ctx.hasTimelineField) return ctx.by.get("scam.timeline")?.[0]?.value.trim() || null;
    return fmtTimeline(ctx.meta) || null;
  }
  if (name === "payments.count") return ctx.pays.length ? String(ctx.pays.length) : null;
  if (name === "payments.total") return totalText(ctx);
  if (name === "payments.cheated") {
    const first = ctx.pays[0];
    if (!first || blank(first.amount)) return null;
    for (const p of ctx.pays) if (unresolved(p.amount)) acc.notes.push(noteOf(p.amount!));
    const when = blank(first.time) ? ((acc.missing = true), NOT_FOUND) : fmtTime(first.time!.value, ctx.meta, "clock");
    const one = `${money(first.amount!.value, ctx)} at ${when}`;
    if (ctx.pays.length === 1) return `I was cheated of ${one}.`;
    const total = totalText(ctx) ?? ((acc.missing = true), NOT_FOUND);
    return `I made ${ctx.pays.length} payments totalling ${total}. The first was ${one}.`;
  }
  if (name === "payments.list") {
    if (!ctx.pays.length) return null;
    return ctx.pays.map((p, i) => rowText(ctx, p, i + 1, fmt, acc)).join("\n");
  }
  if (name === "suspect.payee") {
    // one payment: its own payee (as for a payment-scoped line), not every suspect
    const one = ctx.pay ?? (ctx.pays.length === 1 ? ctx.pays[0] : undefined);
    const py = one ? payeesOf(ctx, one) : { list: ctx.suspects, guess: false };
    if (!py.list.length) return null;
    if (py.guess && ctx.suspects.length > 1) acc.notes.push("Check which payee this payment went to.");
    return payeeText(py.list, fmt === "raw" ? "raw" : "prose");
  }
  if (!KEYS.has(name)) return null;
  const { list, guess, ambiguous } = pickG(ctx, name);
  if (ambiguous) acc.notes.push(name === "suspect.bank" ? "Check the bank matches this account." : "Check the name matches this account.");
  if (!list.length) return null;
  if (guess) acc.notes.push(name === "suspect.bank" ? "Check the bank matches this account." : "Check the name matches this account.");
  const used = star ? list : [list[0]];
  for (const f of used) if (unresolved(f)) acc.notes.push(noteOf(f));
  return used.map((f) => show(f, ctx, fmt) + inlineNote(f, ctx)).join(star ? ", " : "");
}

type Out = { text: string; missing: boolean; notes: string[] };
function renderTemplate(t: Template, ctx: Ctx): Out {
  const acc: Acc = { notes: [], missing: false };
  const text = t.replace(TOKEN, (_m, name: string, star: string | undefined, fmt: string | undefined) => {
    const v = token(name, !!star, fmt, ctx, acc);
    if (v === null) {
      acc.missing = true;
      return fmt === "blank" ? "___" : NOT_FOUND;
    }
    return v;
  });
  return { text, missing: acc.missing, notes: [...new Set(acc.notes)] };
}

const toLine = (o: Out): RenderedLine => ({ text: o.text, missing: o.missing, ...(o.notes.length ? { note: o.notes.join(" ") } : {}) });

function renderFields(f: FormField, ctx: Ctx): RenderedField[] {
  const base = { ...(f.help ? { help: f.help } : {}), ...(f.optional ? { optional: true } : {}) };
  if (f.expand && KEYS.has(f.from)) {
    const { list } = pickG(ctx, f.from);
    if (!list.length) return [{ label: f.label, value: NOT_FOUND, missing: true, ...base }];
    return list.map((x, i) => ({
      label: list.length > 1 ? `${f.label} ${i + 1}` : f.label,
      value: x.value,
      missing: false,
      ...base,
      ...(unresolved(x) ? { note: noteOf(x) } : {}),
    }));
  }
  const o = renderTemplate(KEYS.has(f.from) ? `{${f.from}}` : f.from, ctx);
  return [{ label: f.label, value: o.text, missing: o.missing, ...base, ...(o.notes.length ? { note: o.notes.join(" ") } : {}) }];
}

function renderSteps(steps: FormStep[], ctx: Ctx): RenderedForm["steps"] {
  return steps.flatMap((s) => {
    const fields = (c: Ctx) => s.fields.flatMap((f) => renderFields(f, c));
    if (!s.perPayment) return [{ title: s.title, fields: fields(ctx) }];
    const pays = ctx.acct ? acctPays(ctx).pays : ctx.pays;
    if (!pays.length) return [{ title: s.title, fields: fields(ctx) }];
    return pays.map((p, i) => ({
      title: pays.length > 1 ? `${s.title} — transfer ${i + 1} of ${pays.length}` : s.title,
      fields: fields({ ...ctx, pay: p }),
    }));
  });
}

function renderCallCard(lines: Template[], ctx: Ctx): RenderedLine[] {
  const out: RenderedLine[] = [];
  const multi = ctx.pays.length > 1;
  for (let i = 0; i < lines.length; ) {
    if (!multi || !PAY_SCOPED_LINE.test(lines[i])) {
      out.push(toLine(renderTemplate(lines[i], ctx)));
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && PAY_SCOPED_LINE.test(lines[j])) j++;
    ctx.pays.forEach((p, k) => {
      for (const l of lines.slice(i, j)) {
        const r = toLine(renderTemplate(l, { ...ctx, pay: p }));
        out.push({ ...r, text: `Payment ${k + 1}. ${r.text}` });
      }
    });
    i = j;
  }
  return out;
}

export function renderPlaybook(pb: Playbook, all: ReviewField[], meta: CaseMeta): RenderedPlaybook {
  const hasTimelineField = all.some((f) => f.key === "scam.timeline");
  const fields = all.filter((f) => !AI_TEXT.has(f.key) || f.confirmed);
  const by = new Map<string, ReviewField[]>();
  for (const f of fields) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  const pays = buildPays(by);
  const suspects = fields.filter((f) => f.key === "suspect.upi" || f.key === "suspect.account");
  const accounts = by.get("suspect.account") ?? [];
  const exact = pays.length > 0 && pays.every((p) => suspects.some((s) => s.payIdxs?.includes(p.idx)));
  const ctx: Ctx = { by, meta, pays, suspects, accounts, exact, hasTimelineField };

  const callCard = pb.callCard ? { number: pb.callCard.number, lines: renderCallCard(pb.callCard.lines, ctx) } : undefined;

  const forms: RenderedForm[] = [];
  for (const def of pb.forms) {
    const mk = (c: Ctx, id: string, title: string, extra: string[]): RenderedForm => {
      const notes = [...(def.notes ?? []), ...extra];
      return { id, title, ...(notes.length ? { notes } : {}), steps: renderSteps(def.steps, c) };
    };
    if (!def.perSuspectAccount) {
      forms.push(mk(ctx, def.id, def.title, []));
      continue;
    }
    const count = Math.max(1, accounts.length);
    for (let i = 0; i < count; i++) {
      const c: Ctx = accounts.length ? { ...ctx, acct: { f: accounts[i], i } } : ctx;
      const extra: string[] = [];
      if (pays.length > accounts.length && accounts.length > 0)
        extra.push(
          `You have ${pays.length} payments and ${accounts.length} suspect account${accounts.length === 1 ? "" : "s"}. Each form lists every transfer to its account: check the list is right.`,
        );
      else if (accounts.length > 1 && pays.length !== accounts.length)
        extra.push(`You have ${pays.length} payment(s) and ${accounts.length} suspect accounts. Check which payment went to which account.`);
      if (accounts.length > 1 && c.acct && acctPays(c).guess) extra.push("We matched payments to accounts by order. Check which payment went to this account.");
      if (accounts.length > 1) extra.push("IASC takes one report per victim-account to suspect-account pair. File each one separately.");
      forms.push(mk(c, `${def.id}-${i + 1}`, count > 1 ? `${def.title} (${i + 1} of ${count})` : def.title, extra));
    }
  }

  const letters = pb.letters.map((l) => {
    const o = renderTemplate(l.body, { ...ctx, inline: true });
    return { id: l.id, title: l.title, text: o.text, missing: o.missing };
  });

  const earliestPay = (): string | null => {
    const ms = pays
      .map((p) => (blank(p.time) ? null : parseTime(p.time!.value, meta.tz)))
      .filter((x): x is number => x !== null);
    return ms.length ? new Date(Math.min(...ms)).toISOString() : null;
  };
  const deadlines = pb.deadlines.map((d) => {
    let from = meta.openedAt;
    let label = d.label;
    let approx = false;
    if (d.from === "calledAt") {
      if (meta.calledAt) from = meta.calledAt;
      else label = d.labelFallback ?? d.label;
    } else if (d.from === "scamAt") {
      const found = meta.scamAt ?? earliestPay();
      if (found) from = found;
      else {
        approx = true;
        label = `About: ${d.label} (we could not find when the money left your account, so this date is approximate)`;
      }
    }
    return { id: d.id, label, due: deadline(from, d.rule, meta.tz).toISOString(), ...(approx ? { approx } : {}) };
  });

  return {
    id: pb.id,
    channelName: pb.channelName,
    ...(callCard ? { callCard } : {}),
    forms,
    letters,
    deadlines,
    uploadLimitBytes: pb.uploadLimitBytes,
    verifyNote: pb.verifyNote,
  };
}
