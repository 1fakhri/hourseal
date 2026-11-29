// Turns confirmed review fields into a playbook's concrete output. Pure: no I/O, nothing is filed.
// A value that is not there renders as NOT_FOUND and the line/field is marked `missing`; we never invent one.
import { formatMoney, parseTime } from "@/lib/checks/crossChecks";
import type { FieldKey, ReviewField } from "@/lib/review/buildFields";
import { deadline } from "./deadlines";
import type {
  CaseMeta,
  FormDef,
  FormField,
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
  "suspect.phone", "suspect.name", "victim.account", "scam.type", "scam.narrative", "receipt.dropped",
] satisfies FieldKey[]);
const TOKEN = /(?<!\{)\{([A-Za-z][A-Za-z.]*)(\*)?(?:\|([a-z]+))?\}(?!\})/g;
// Repeated keys that belong to one victim -> suspect pair: the i-th form takes the i-th value.
const PAIR_SCOPED = (k: string) => k.startsWith("payment.") || k.startsWith("suspect.");

type Ctx = { by: Map<string, ReviewField[]>; meta: CaseMeta; pair?: number };
type Out = { text: string; missing: boolean; notes: string[] };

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
const fmtTimeline = (meta: CaseMeta): string =>
  (meta.timeline ?? []).map((e) => `${fmtTime(e.at, meta, "full")}: ${e.summary}`).join("\n");

// ---- tokens ----
function pick(ctx: Ctx, key: string): ReviewField[] {
  const all = (ctx.by.get(key) ?? []).filter((f) => f.value.trim() !== "");
  if (ctx.pair === undefined || !PAIR_SCOPED(key) || all.length === 0) return all;
  if (key === "suspect.account") return [all[ctx.pair]];
  return [all[ctx.pair] ?? all[0]];
}
const show = (f: ReviewField, ctx: Ctx, fmt?: string): string => {
  if (f.key === "payment.amount") return formatMoney(f.value, ctx.meta.country);
  if (f.key === "payment.time") return fmtTime(f.value, ctx.meta, fmt === "clock" ? "clock" : "full");
  return f.value;
};
const noteOf = (f: ReviewField): string | null =>
  f.status === "mismatch" && !f.confirmed
    ? f.key.startsWith("payment.")
      ? `Using the receipt value. ${f.reason ?? ""}`.trim()
      : `Not yet resolved. ${f.reason ?? ""}`.trim()
    : null;

function token(name: string, star: boolean, fmt: string | undefined, ctx: Ctx, notes: string[]): string | null {
  if (name === "meta.reporter")
    return ctx.meta.role === "family"
      ? "Tidak, saya mewakili korban (No, I am reporting for the victim)"
      : "Ya, saya korban (Yes, I am the victim)";
  if (name === "meta.relation")
    return ctx.meta.role === "family" ? "Keluarga (Family)" : "Not needed: you are the victim";
  if (name === "meta.today") {
    const ms = parseTime(ctx.meta.openedAt, ctx.meta.tz);
    return ms === null ? null : parts(ms, ctx.meta.tz).date;
  }
  if (name === "meta.timeline") return fmtTimeline(ctx.meta) || null;
  if (name === "suspect.payee") {
    const upis = pick(ctx, "suspect.upi").map((f) => `UPI ID ${f.value}`);
    const accs = pick(ctx, "suspect.account").map((f) => `account ${f.value}`);
    return [...upis, ...accs].join(" / ") || null;
  }
  if (!KEYS.has(name)) return null;
  const list = pick(ctx, name);
  if (!list.length) return null;
  const used = star ? list : [list[0]];
  for (const f of used) {
    const n = noteOf(f);
    if (n) notes.push(n);
  }
  return used.map((f) => show(f, ctx, fmt)).join(star ? ", " : "");
}

function renderTemplate(t: Template, ctx: Ctx): Out {
  const notes: string[] = [];
  let missing = false;
  const text = t.replace(TOKEN, (_m, name: string, star: string | undefined, fmt: string | undefined) => {
    const v = token(name, !!star, fmt, ctx, notes);
    if (v === null) {
      missing = true;
      return NOT_FOUND;
    }
    return v;
  });
  return { text, missing, notes: [...new Set(notes)] };
}

const toLine = (o: Out): RenderedLine => ({ text: o.text, missing: o.missing, ...(o.notes.length ? { note: o.notes.join(" ") } : {}) });

function renderField(f: FormField, ctx: Ctx): RenderedField {
  const o = renderTemplate(KEYS.has(f.from) ? `{${f.from}}` : f.from, ctx);
  return {
    label: f.label,
    value: o.text,
    missing: o.missing,
    ...(f.help ? { help: f.help } : {}),
    ...(o.notes.length ? { note: o.notes.join(" ") } : {}),
    ...(f.optional ? { optional: true } : {}),
  };
}

function renderForm(def: FormDef, ctx: Ctx, id: string, title: string, extraNotes: string[] = []): RenderedForm {
  const notes = [...(def.notes ?? []), ...extraNotes];
  return {
    id,
    title,
    ...(notes.length ? { notes } : {}),
    steps: def.steps.map((s) => ({ title: s.title, fields: s.fields.map((f) => renderField(f, ctx)) })),
  };
}

export function renderPlaybook(pb: Playbook, fields: ReviewField[], meta: CaseMeta): RenderedPlaybook {
  const by = new Map<string, ReviewField[]>();
  for (const f of fields) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  const ctx: Ctx = { by, meta };

  let callCard: RenderedPlaybook["callCard"];
  if (pb.callCard) {
    const lines = pb.callCard.lines.map((l) => toLine(renderTemplate(l, ctx)));
    const pays = (by.get("payment.amount") ?? []).length;
    if (pays > 1) lines.push({ text: `I made ${pays} payments in total. The others are in my written complaint.`, missing: false });
    callCard = { number: pb.callCard.number, lines };
  }

  const forms: RenderedForm[] = [];
  for (const def of pb.forms) {
    if (!def.perSuspectAccount) {
      forms.push(renderForm(def, ctx, def.id, def.title));
      continue;
    }
    const accounts = pick(ctx, "suspect.account");
    const count = Math.max(1, accounts.length);
    const payments = (by.get("payment.amount") ?? []).length;
    for (let i = 0; i < count; i++) {
      const extra =
        count > 1 && payments !== count
          ? [`You have ${payments} payment(s) and ${count} suspect accounts. Check which payment went to which account.`]
          : [];
      forms.push(
        renderForm(
          def,
          { ...ctx, pair: accounts.length ? i : undefined },
          `${def.id}-${i + 1}`,
          count > 1 ? `${def.title} (${i + 1} of ${count})` : def.title,
          [...extra, ...(count > 1 ? ["IASC takes one report per victim-account to suspect-account pair. File each one separately."] : [])],
        ),
      );
    }
  }

  const letters = pb.letters.map((l) => {
    const o = renderTemplate(l.body, ctx);
    return { id: l.id, title: l.title, text: o.text, missing: o.missing };
  });

  const deadlines = pb.deadlines.map((d) => {
    const from = d.from === "scamAt" && meta.scamAt ? meta.scamAt : meta.openedAt;
    return { id: d.id, label: d.label, due: deadline(from, d.rule, meta.tz).toISOString() };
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
