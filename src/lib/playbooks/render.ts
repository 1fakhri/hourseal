// Turns confirmed review fields into a playbook's concrete output. Pure: no I/O, nothing is filed.
// A value that is not there is never invented and never replaced by a UI string: a form field is left empty and
// marked `missing` (the screen says what to do), and a document gets a blank line (BLANK) and lists what it
// needs in `needs`, shown above it.
import { quoteSafe } from "@/lib/ai/sanitize";
import { formatMoney, parseTime } from "@/lib/checks/crossChecks";
import { formatChronoId, formatClock, formatDateId, formatWhen, formatWhenId, formatWhenIdShort } from "@/lib/case/format";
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

/** The blank a generated document leaves for anything we could not find. */
export const BLANK = "____________";
const OMIT = "\u0000omit\u0000";
// the user left this text out (an empty story they chose): its line, and a heading line just above it, go
const LEFT_OUT = "\u0000leftout\u0000";

const KEYS = new Set<string>([
  "payment.amount", "payment.time", "payment.ref", "suspect.upi", "suspect.account", "suspect.bank",
  "suspect.phone", "suspect.name", "victim.account", "victim.bank", "scam.type", "scam.narrative", "scam.timeline", "receipt.dropped",
] satisfies FieldKey[]);
// AI-written free text: it reaches a letter or a form only as the user confirmed or edited it.
const AI_TEXT = new Set<string>(["scam.narrative", "scam.timeline"] satisfies FieldKey[]);
// what is used only once read: the AI texts, and a scam type the AI and the rules disagree on (unconfirmed only then)
const READ = new Set<string>([...AI_TEXT, "scam.type"]);
const TOKEN = /(?<!\{)\{([A-Za-z][A-Za-z.]*)(\*)?(?:\|([a-z]+))?\}(?!\})/g;
const PAY_SCOPED_LINE = /\{(?:payment\.ref|suspect\.payee)/;

// What a blank stands for, as the "needs you" list above a document says it.
const NEED: Record<string, string> = {
  "payment.amount": "the amount",
  "payment.time": "when you paid",
  "suspect.account": "the scammer's account number",
  "suspect.upi": "the scammer's UPI ID",
  "suspect.payee": "who you paid",
  "suspect.bank": "the scammer's bank",
  "suspect.name": "the account holder's name",
  "suspect.holders": "the account holder's name",
  "suspect.phone": "the scammer's phone number",
  "victim.account": "your account number",
  "victim.account.full": "your full account number",
  "victim.bank": "your bank",
  "scam.narrative": "what happened",
  "scam.type": "how it started",
  "meta.timeline": "the chronology",
  "meta.today": "the date",
  "payments.total": "the total amount",
  "payments.subject": "the total amount",
  "payments.cheated": "the amount",
  "payments.list": "the payments",
};
const needOf = (name: string, meta: CaseMeta) =>
  name === "payment.ref" ? (meta.country === "in" ? "the UTR (transaction ID)" : "the reference number") : (NEED[name] ?? "a missing detail");
const CHECK_WHAT: Record<string, string> = { "payment.amount": "the amount", "payment.time": "the time", "payment.ref": "the reference" };

// The scam type as the Indonesian chronology says it (what the scammer claimed to be).
const SCAM_ID: Record<string, string> = {
  digital_arrest: "Pelaku mengaku sebagai polisi atau petugas, dan mengancam akan menangkap saya.",
  fake_bank_cs: "Pelaku mengaku sebagai petugas layanan nasabah (customer service) bank.",
  fake_courier: "Pelaku mengaku sebagai kurir atau jasa pengiriman paket.",
  investment: "Pelaku menawarkan investasi dengan keuntungan besar.",
  job_task: "Pelaku menawarkan pekerjaan atau tugas online berbayar.",
  loan_app: "Pelaku menawarkan atau menagih pinjaman online.",
  family_impersonation: "Pelaku mengaku sebagai anggota keluarga saya dengan nomor baru.",
  marketplace: "Pelaku mengaku sebagai penjual atau pembeli di marketplace.",
  other: "Pelaku membujuk saya untuk mentransfer uang.",
};

// One payment, assembled from the payment.* fields that share a payIdx (or, without it, an occurrence index).
type Pay = { idx: number; amount?: ReviewField; time?: ReviewField; ref?: ReviewField };
type Ctx = {
  by: Map<string, ReviewField[]>;
  meta: CaseMeta;
  pays: Pay[];
  suspects: ReviewField[]; // UPI + account fields, and a phone number a payment went to, in field order
  accounts: ReviewField[];
  exact: boolean; // every payment is tied to its recipient through payIdxs
  acct?: { f: ReviewField; i: number }; // account-scoped form
  pay?: Pay; // payment-scoped rendering
  inline?: boolean; // documents: what needs checking goes to `needs`, never into the text
  unread?: Set<string>; // AI texts present but not read by the user yet
  masked?: { lines: Record<string, string>; last: string }; // the victim's account is masked: its lines' wording
};
type Acc = { notes: string[]; missing: boolean; needs: string[] };

const blank = (f?: ReviewField): boolean => !f || f.value.trim() === "";

// ---- time ----
function fmtTime(value: string, meta: CaseMeta, style: "full" | "clock"): string {
  const ms = parseTime(value, meta.tz);
  if (ms === null) return value;
  const iso = new Date(ms).toISOString();
  if (style === "full") return formatWhen(iso, meta.tz);
  const opened = parseTime(meta.openedAt, meta.tz);
  const day = (x: number) => formatDateId(new Date(x).toISOString(), meta.tz);
  const today = opened !== null && day(opened) === day(ms);
  return `${formatClock(iso, meta.tz)} ${today ? "today" : `on ${formatWhen(iso, meta.tz).split(",")[0]}`}`;
}
export type ChronologyEvent = { at: string; summary: string; actor?: string; quoted?: true; by?: string; otp?: true };
/** The letter's language. */
export type ChronologyContext = { lang: "en" | "id" };
export const chronologyContext = (_events: ChronologyEvent[], country: string): ChronologyContext => ({ lang: country === "id" ? "id" : "en" });
// who wrote a quoted line, from the structured actor only: the victim is "I"; anyone else carries a fixed marker after
// their name that no display name can fake or drop (a name that looks like "I" or the victim's still reads as another's)
const WROTE = {
  en: {
    me: "I wrote",
    other: (name: string) => (name ? `${name} (other person) wrote` : "The other person wrote"),
    empty: "(empty message)",
    otpMe: "I sent the one-time code (OTP). The code is left out here.",
    otpOther: (name: string) => `${name ? `${name} (other person)` : "The other person"} wrote a one-time code (OTP). The code is left out here.`,
  },
  id: {
    me: "Saya menulis",
    other: (name: string) => (name ? `${name} (pihak lain) menulis` : "Mereka menulis"),
    empty: "(pesan kosong)",
    otpMe: "Saya mengirimkan kode OTP. Kodenya tidak dicantumkan di sini.",
    otpOther: (name: string) => `${name ? `${name} (pihak lain)` : "Mereka"} menuliskan kode OTP. Kodenya tidak dicantumkan di sini.`,
  },
} as const;
/**
 * One chronology event as written, the one place the review screen, the letters and the forms get it from: a quoted
 * chat line (the rules chronology) gets its attribution here, from the structured actor, never from the text or a
 * name: "I wrote: “…”" for the victim, "<sender> (other person) wrote: “…”" for anyone else (L-N1). The
 * restored body and sender are allowlisted here (quoteSafe), after the tokens are restored: a name or ID from the
 * chat cannot bring a quote mark back.
 */
export function eventText(e: ChronologyEvent, ctx: ChronologyContext = { lang: "en" }): string {
  const w = WROTE[ctx.lang];
  // a one-time code is never written out (UI gate 2, B3): the line says one was sent
  if (e.otp) return e.actor === "victim" ? w.otpMe : w.otpOther(e.actor === "victim" ? "" : quoteSafe(e.by ?? ""));
  if (!e.quoted) return e.summary;
  const who = e.actor === "victim" ? w.me : w.other(quoteSafe(e.by ?? ""));
  return `${who}: “${quoteSafe(e.summary) || w.empty}”`;
}
/**
 * The chronology as letters and forms carry it: one line per event, "20 Nov 2026, 9:41 PM: summary" (India) or
 * "20 Nov 2026 pukul 21.19 WIB: …" (Indonesia, written in Indonesian throughout: UI gate 2, B3).
 */
export const chronologyText = (events: ChronologyEvent[], tz: string, country = "in"): string => {
  const ctx = chronologyContext(events, country);
  const when = (at: string) => (ctx.lang === "id" ? formatChronoId(at, tz) : fmtTime(at, { tz } as CaseMeta, "full"));
  return events.map((e) => `${when(e.at)}: ${eventText(e, ctx)}`).join("\n");
};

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

/**
 * Who a payment went to. A payment tied to its recipients (payIdxs: a receipt's payee, or the chat's destination) gets
 * exactly them. For a payment nothing ties:
 * - a payee tied to another payment is never offered for it (U5 fix rounds 1 and 3): only the suspects no payment is
 *   tied to are candidates, and with none left the payee is unknown (the line says so, as for any missing detail);
 * - whatever is offered is a guess, so every surface says to check it (U5 fix rounds 2 and 3), except the one case
 *   with nothing to doubt: a single suspect and nothing tied at all.
 */
function payeesOf(ctx: Ctx, pay: Pay): { list: ReviewField[]; guess: boolean } {
  const tied = ctx.suspects.filter((s) => s.payIdxs?.includes(pay.idx));
  if (ctx.exact || tied.length) return { list: tied, guess: false };
  const pool = ctx.suspects.filter((s) => !s.payIdxs?.length);
  const open = ctx.pays.filter((p) => !ctx.suspects.some((s) => s.payIdxs?.includes(p.idx)));
  const anyTied = open.length < ctx.pays.length;
  if (!anyTied && ctx.suspects.length === 1) return { list: ctx.suspects, guess: false };
  if (pool.length > 1 && pool.length === open.length) return { list: [pool[open.indexOf(pay)]], guess: true };
  return { list: pool, guess: true };
}
function payeeText(list: ReviewField[], style: "prose" | "raw"): string {
  const upis = list.filter((f) => f.key === "suspect.upi");
  const accs = list.filter((f) => f.key === "suspect.account");
  const phones = list.filter((f) => f.key === "suspect.phone");
  if (style === "raw") return [...upis, ...accs, ...phones].map((f) => f.value).join(", ");
  return [...upis.map((f) => `UPI ID ${f.value}`), ...accs.map((f) => `account ${f.value}`), ...phones.map((f) => `phone number ${f.value}`)].join(" / ");
}

/**
 * The payments to the current account: those tied to it. With no ties at all, as before. An account nothing ties, next
 * to one that is tied: among the payments tied to no suspect, and always a guess (U5 fix round 2).
 */
function acctPays(ctx: Ctx): { pays: Pay[]; guess: boolean } {
  const a = ctx.acct!;
  if (ctx.exact || a.f.payIdxs?.length) return { pays: ctx.pays.filter((p) => a.f.payIdxs?.includes(p.idx)), guess: false };
  if (!ctx.suspects.some((s) => s.payIdxs?.length)) {
    if (ctx.accounts.length === 1) return { pays: ctx.pays, guess: false };
    if (ctx.accounts.length === ctx.pays.length) return { pays: [ctx.pays[a.i]], guess: true };
    return { pays: [], guess: true };
  }
  const open = ctx.pays.filter((p) => !ctx.suspects.some((s) => s.payIdxs?.includes(p.idx)));
  const free = ctx.accounts.filter((f) => !f.payIdxs?.length);
  if (free.length === 1) return { pays: open, guess: true };
  if (free.length === open.length) return { pays: [open[free.indexOf(a.f)]], guess: true };
  return { pays: [], guess: true };
}

const sameSource = (a: ReviewField["source"], b: ReviewField["source"]) =>
  (a.kind === "chat" && b.kind === "chat" && a.messageId === b.messageId) ||
  (a.kind === "receipt" && b.kind === "receipt" && a.fileId === b.fileId);

/**
 * The names that are an account's holder (U4 item 2): only a name read where it is shown as the holder or payee, which
 * is a receipt's payee name. A sender's display name or a name the chat mentions is never one ("CS Bank Nusantara" is
 * what the scammer called themselves on WhatsApp, not who owns the account).
 */
const holderNames = (ctx: Ctx): ReviewField[] => (ctx.by.get("suspect.name") ?? []).filter((f) => f.source.kind === "receipt");

/**
 * Every name the scammer used that the user kept (U10 item 1): the receipt's payee name first, then the names and
 * organisations from the chat ("Mumbai Cyber Cell", a name only the AI found and the user confirmed), in the order the
 * case found them, each once (case and spacing ignored). A name the user marked not the scammer's is no longer a field,
 * and the victim's own name never was one (the request's role rules drop it).
 */
function namesUsed(ctx: Ctx): ReviewField[] {
  const all = (ctx.by.get("suspect.name") ?? []).filter((f) => f.value.trim() !== "");
  const seen = new Set<string>();
  return [...all.filter((f) => f.source.kind === "receipt"), ...all.filter((f) => f.source.kind !== "receipt")].filter((f) => {
    const k = f.value.trim().replace(/\s+/g, " ").toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Holder name / bank for the current account: same source first, then (bank only) a lone value, then index-pair
 * (flagged). Never another account's value. A holder name is only the one the account's own receipt shows: never paired
 * by count or order.
 */
function assoc(ctx: Ctx, key: string): { f?: ReviewField; guess: boolean; ambiguous?: boolean } {
  const holder = key === "suspect.name";
  const list = holder ? holderNames(ctx) : (ctx.by.get(key) ?? []);
  const a = ctx.acct!;
  const same = list.filter((f) => sameSource(f.source, a.f.source));
  // same-source match only when exactly one account has that source too
  const accountsHere = ctx.accounts.filter((x) => sameSource(x.source, a.f.source)).length;
  if (same.length === 1 && accountsHere === 1) return { f: same[0], guess: false };
  if (holder) return { guess: false, ambiguous: same.length > 0 };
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
  } else if (key === "suspect.name") list = namesUsed(ctx);
  else list = ctx.by.get(key) ?? [];
  return { list: list.filter((f) => f.value.trim() !== ""), guess, ambiguous };
}

// ---- values ----
const money = (v: string, ctx: Ctx) => formatMoney(v, ctx.meta.country);
const show = (f: ReviewField, ctx: Ctx, fmt?: string): string => {
  if (f.key === "payment.amount") return money(f.value, ctx);
  if (f.key === "payment.time")
    return ctx.meta.country === "id" && fmt !== "clock" ? formatWhenIdShort(f.value, ctx.meta.tz) : fmtTime(f.value, ctx.meta, fmt === "clock" ? "clock" : "full");
  return f.value;
};
const unresolved = (f?: ReviewField) => !!f && f.status === "mismatch" && !f.confirmed;
const noteOf = (f: ReviewField): string =>
  f.key.startsWith("payment.")
    ? `Using the receipt value. ${f.reason ?? ""}`.trim()
    : `Not yet resolved. ${f.reason ?? ""}`.trim();
/** An unresolved value: a note under a form field, or a "check" line above a document. */
function flag(f: ReviewField, ctx: Ctx, acc: Acc) {
  if (!unresolved(f)) return;
  if (ctx.inline) acc.needs.push(`Check ${CHECK_WHAT[f.key] ?? "this detail"}: ${f.reason ?? "it may not be right"}`);
  else acc.notes.push(noteOf(f));
}
const missingHere = (acc: Acc, name: string, ctx: Ctx) => {
  acc.missing = true;
  acc.needs.push(needOf(name, ctx.meta));
  return BLANK;
};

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

/** Bank and holder name of one suspect account, never another account's (see assoc). */
function accountDetails(ctx: Ctx, f: ReviewField): { bank?: string; name?: string } {
  const i = ctx.accounts.indexOf(f);
  if (i < 0) return {};
  const c: Ctx = { ...ctx, acct: { f, i } };
  const bank = assoc(c, "suspect.bank");
  const name = assoc(c, "suspect.name");
  return { ...(bank.f && !bank.guess ? { bank: bank.f.value } : {}), ...(name.f && !name.guess ? { name: name.f.value } : {}) };
}

function rowText(ctx: Ctx, pay: Pay, k: number, style: string | undefined, acc: Acc): string {
  const id = style === "id";
  const part = (f: ReviewField | undefined, name: string, optional = false): string => {
    if (blank(f)) return optional ? "" : missingHere(acc, name, ctx);
    flag(f!, ctx, acc);
    return f!.key === "payment.time" && id ? formatWhenId(f!.value, ctx.meta.tz) : show(f!, ctx);
  };
  const amount = part(pay.amount, "payment.amount");
  const time = part(pay.time, "payment.time");
  const ref = part(pay.ref, "payment.ref", id);
  const py = payeesOf(ctx, pay);
  if (py.guess && py.list.length) acc.needs.push("Check which account each payment went to");
  const gap = receiptGapSentence(ctx, pay, id);
  if (id) {
    const accs = py.list.filter((x) => x.key === "suspect.account");
    let dest: string;
    if (!accs.length) dest = `ke rekening ${missingHere(acc, "suspect.account", ctx)}`;
    else
      dest = accs
        .map((a) => {
          const d = accountDetails(ctx, a);
          return `ke rekening ${a.value}${d.bank ? ` (${d.bank})` : ""}${d.name ? ` atas nama ${d.name}` : ""}`;
        })
        .join(" dan ");
    return `${k}. Pada ${time}, saya mentransfer ${amount} ${dest}${ref ? `, nomor referensi ${ref}` : ""}.${gap}`;
  }
  const payee = py.list.length ? payeeText(py.list, "prose") : missingHere(acc, "suspect.payee", ctx);
  return `${k}. ${amount} on ${time}, transaction ID / UTR ${ref}, paid to ${payee}${gap}`;
}

/**
 * M15: the user settled a mismatch on a value the receipt does not show (receiptSays: the chat's, or one they typed), so
 * the letter says what the receipt shows, in one plain sentence on the line under the payment, in the letter's language.
 * "" when every value of the payment is the receipt's own.
 */
function receiptGapSentence(ctx: Ctx, pay: Pay, id: boolean): string {
  const parts: string[] = [];
  for (const f of [pay.amount, pay.time, pay.ref]) {
    const v = f?.receiptSays?.trim();
    if (!f || !v) continue;
    if (f.key === "payment.amount") parts.push(`${id ? "jumlah" : "the amount"} ${money(v, ctx)}`);
    else if (f.key === "payment.time") parts.push(id ? `waktu ${formatWhenId(v, ctx.meta.tz)}` : `the time ${fmtTime(v, ctx.meta, "full")}`);
    else parts.push(id ? `nomor referensi ${v}` : `the ${ctx.meta.country === "in" ? "UTR" : "reference"} ${v}`);
  }
  if (!parts.length) return "";
  return id
    ? `\nBukti transfer saya untuk transfer ini menunjukkan ${parts.join(" dan ")}.`
    : `\nMy receipt for this payment shows ${parts.join(" and ")}.`;
}

function token(name: string, star: boolean, fmt: string | undefined, ctx: Ctx, acc: Acc): string | null {
  const text = name === "meta.timeline" ? "scam.timeline" : name === "scam.narrative" ? "scam.narrative" : null;
  if (text) {
    const f = ctx.by.get(text)?.[0];
    if (f?.confirmed && !f.value.trim()) return LEFT_OUT;
  }
  if (name === "meta.today") {
    const ms = parseTime(ctx.meta.openedAt, ctx.meta.tz);
    if (ms === null) return null;
    const iso = new Date(ms).toISOString();
    return fmt === "id" ? formatDateId(iso, ctx.meta.tz) : formatWhen(iso, ctx.meta.tz).split(",")[0];
  }
  if (name === "meta.timeline") {
    // only the reviewed chronology, once confirmed (unconfirmed AI text is filtered out). A case reviewed before the
    // chronology field existed has none: its AI timeline was never read by the user, so it is not used.
    return ctx.by.get("scam.timeline")?.[0]?.value.trim() || null;
  }
  if (name === "meta.firstContact") {
    // when the chat with the scammer began: the WhatsApp export's first message (a fact, not AI wording)
    if (!ctx.meta.chatStart) return null;
    return `Percakapan dengan pelaku melalui WhatsApp dimulai pada ${formatWhenId(ctx.meta.chatStart, ctx.meta.tz)}.`;
  }
  if (name === "scam.type" && fmt === "id") {
    const code = ctx.by.get("scam.type")?.[0]?.code;
    return SCAM_ID[code ?? "other"] ?? SCAM_ID.other;
  }
  if (name === "meta.branch") {
    // "The Branch Manager, Kotak Mahindra Bank" (UI gate 2, m7): the user's own bank when it is known
    const bank = ctx.by.get("victim.bank")?.[0]?.value.trim();
    return bank ? `The Branch Manager, ${bank}` : "The Branch Manager";
  }
  if (name === "payments.subject") {
    // one payment is "an unauthorised transaction of ₹49,999", several "unauthorised transactions totalling …" (m7)
    const total = totalText(ctx);
    if (!total) return null;
    return ctx.pays.length === 1 ? `an unauthorised transaction of ${total}` : `unauthorised transactions totalling ${total}`;
  }
  if (name === "suspect.holders") {
    // every account holder's name a receipt shows (U4 item 2), once each, in field order
    const names = [...new Set(holderNames(ctx).map((f) => f.value.trim()).filter(Boolean))];
    return names.length ? names.join(", ") : null;
  }
  if (name === "payments.count") return ctx.pays.length ? String(ctx.pays.length) : null;
  if (name === "payments.total") return totalText(ctx);
  if (name === "payments.cheated") {
    const first = ctx.pays[0];
    if (!first || blank(first.amount)) return null;
    for (const p of ctx.pays) if (p.amount) flag(p.amount, ctx, acc);
    const when = blank(first.time) ? missingHere(acc, "payment.time", ctx) : fmtTime(first.time!.value, ctx.meta, "clock");
    const one = `${money(first.amount!.value, ctx)} at ${when}`;
    if (ctx.pays.length === 1) return `I was cheated of ${one}.`;
    const total = totalText(ctx) ?? missingHere(acc, "payments.total", ctx);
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
    if (py.guess) acc.notes.push("Check which payee this payment went to.");
    return payeeText(py.list, fmt === "raw" ? "raw" : "prose");
  }
  if (!KEYS.has(name)) return null;
  const { list, guess, ambiguous } = pickG(ctx, name);
  if (ambiguous || guess) acc.notes.push(name === "suspect.bank" ? "Check the bank matches this account." : "Check the name matches this account.");
  if (!list.length) return null;
  const used = star ? list : [list[0]];
  for (const f of used) flag(f, ctx, acc);
  return used.map((f) => show(f, ctx, fmt)).join(star ? ", " : "");
}

type Out = { text: string; missing: boolean; notes: string[]; needs: string[] };
function renderTemplate(t: Template, ctx: Ctx): Out {
  const acc: Acc = { notes: [], missing: false, needs: [] };
  if (ctx.masked) t = maskedLines(t, ctx.masked, acc, ctx);
  const text = t.replace(TOKEN, (_m, name: string, star: string | undefined, fmt: string | undefined) => {
    const v = token(name, !!star, fmt, ctx, acc);
    if (v === null) return fmt === "omit" ? OMIT : missingHere(acc, name, ctx);
    return v;
  });
  // a line whose optional detail is unknown is left out of a document entirely ("Beneficiary bank: …")
  let kept = text.includes(OMIT) ? text.split("\n").filter((l) => !l.includes(OMIT)).join("\n") : text;
  if (kept.includes(LEFT_OUT) && kept.trim() !== LEFT_OUT) kept = dropSections(kept);
  return { text: kept, missing: acc.missing, notes: [...new Set(acc.notes)], needs: [...new Set(acc.needs)] };
}

/**
 * A masked own account ("XXXX4821") is never written as if it were the number: each line that names it reads as the
 * playbook words it for that case ("My bank account number ends in 4821."), and a blank in it asks for the full number.
 */
function maskedLines(t: Template, m: NonNullable<Ctx["masked"]>, acc: Acc, ctx: Ctx): Template {
  return t
    .split("\n")
    .map((line) => {
      const v = m.lines[line];
      if (!v) return line;
      if (v.includes("{blank}")) missingHere(acc, "victim.account.full", ctx);
      return v.replace("{last}", m.last).replace("{blank}", BLANK);
    })
    .join("\n");
}

/** Removes each left-out line, the heading line just above it ("What happened:"), and the blank line it leaves. */
function dropSections(text: string): string {
  const out: string[] = [];
  for (const l of text.split("\n")) {
    if (!l.includes(LEFT_OUT)) {
      out.push(l);
      continue;
    }
    if (out.length && /:\s*$/.test(out[out.length - 1])) out.pop();
    if (out.length && out[out.length - 1].trim() === "") out.pop();
  }
  return out.join("\n");
}

const toLine = (o: Out): RenderedLine => ({ text: o.text, missing: o.missing, ...(o.notes.length ? { note: o.notes.join(" ") } : {}) });

/**
 * The last digits of a masked number: only digits, mask characters (X * • ·), spaces and dashes, ending in 2 to 6
 * digits, and either starting with a mask character ("X1234", "•4821", "XXXXXX7764", "**** 4821", "XXXX-XXXX-4821") or,
 * when digits come first, with a run of two or more of them (partly masked "50100XXXX6375", "5010 XXXX XXXX 6375").
 * Plain digits are never masked. null when it is not masked. Linear: no nested quantifiers.
 */
export function maskedTail(value: string): string | null {
  const v = value.trim();
  if (!/^[\dX*•·\s-]+$/i.test(v)) return null;
  const compact = v.replace(/[\s-]/g, "");
  if (!/^[X*•·]/i.test(compact) && !/[X*•·]{2}/i.test(compact)) return null;
  return /(?<!\d)\d{2,6}$/.exec(v)?.[0] ?? null;
}
// the victim's own account, as a receipt shows it: often masked. A form needs the full number (U5 item 3)
const MASKABLE = new Set<string>(["victim.account"] satisfies FieldKey[]);

function renderFields(f: FormField, ctx: Ctx): RenderedField[] {
  const base = { ...(f.help ? { help: f.help } : {}), ...(f.optional ? { optional: true } : {}) };
  if (f.do) return [{ label: f.label, value: f.do[ctx.meta.role], missing: false, kind: "do", ...base }];
  const from = f.from ?? "";
  if (f.expand && KEYS.has(from)) {
    const { list } = pickG(ctx, from);
    if (!list.length) return [{ label: f.label, value: "", missing: true, ...base }];
    return list.map((x, i) => ({
      label: list.length > 1 ? `${f.label} ${i + 1}` : f.label,
      value: x.value,
      missing: false,
      ...base,
      ...(unresolved(x) ? { note: noteOf(x) } : {}),
    }));
  }
  const tpl = KEYS.has(from) ? `{${from}}` : from;
  const o = renderTemplate(tpl, ctx);
  // a field that is one value and has none is left empty: the screen says what to do, the form gets nothing
  const single = /^\{[^{}]+\}$/.test(tpl);
  const value = o.missing && single ? "" : o.text;
  const reads = from === "scam.narrative" ? "scam.narrative" : from === "scam.type" ? "scam.type" : from.includes("{meta.timeline") ? "scam.timeline" : null;
  // the user left the story out: the field is empty, and the screen says so
  if (o.text.includes(LEFT_OUT)) return [{ label: f.label, value: "", missing: true, ...base, leftOut: true }];
  const unread = o.missing && !!reads && !!ctx.unread?.has(reads);
  // a masked account can't be pasted into a form: it is still needed, with the digits the receipt shows as the hint
  const last = single && !o.missing && MASKABLE.has(from) ? maskedTail(value) : null;
  if (last) return [{ label: f.label, value: "", missing: true, ...base, masked: { last, role: ctx.meta.role } }];
  return [{ label: f.label, value, missing: o.missing, ...base, ...(o.notes.length ? { note: o.notes.join(" ") } : {}), ...(unread ? { unread: true } : {}) }];
}

/** `n`: the step's number on the official form (a step repeated per payment keeps its number). */
function renderSteps(steps: FormStep[], ctx: Ctx): RenderedForm["steps"] {
  return steps.flatMap((s, k) => {
    const n = k + 1;
    const fields = (c: Ctx) => s.fields.flatMap((f) => renderFields(f, c));
    if (!s.perPayment) return [{ n, title: s.title, fields: fields(ctx) }];
    const pays = ctx.acct ? acctPays(ctx).pays : ctx.pays;
    if (!pays.length) return [{ n, title: s.title, fields: fields(ctx) }];
    return pays.map((p, i) => ({
      n,
      title: pays.length > 1 ? `${s.title}, transfer ${i + 1} of ${pays.length}` : s.title,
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

// never a value still waiting for the user's keep / remove (gate 2, H-1), nor AI wording (or a disputed scam type)
// the user has not read
const renderable = (all: ReviewField[]): ReviewField[] => all.filter((f) => !f.undecided && (READ.has(f.key) ? f.confirmed : true));

/** How many copies of a form the playbook gives: one per suspect account for a per-account form, at least one. */
const copiesOf = (def: Playbook["forms"][number], accounts: number): number => (def.perSuspectAccount ? Math.max(1, accounts) : 1);

/**
 * How many forms the report renders for these fields (`renderPlaybook(...).forms.length`), without rendering them: the
 * case home's IASC card and due list count the same forms the report shows (U2 fix round 1, Important 2).
 */
export function formCount(pb: Playbook, all: ReviewField[]): number {
  const accounts = renderable(all).filter((f) => f.key === "suspect.account").length;
  return pb.forms.reduce((n, def) => n + copiesOf(def, accounts), 0);
}

export function renderPlaybook(pb: Playbook, all: ReviewField[], meta: CaseMeta): RenderedPlaybook {
  const fields = renderable(all);
  const by = new Map<string, ReviewField[]>();
  for (const f of fields) by.set(f.key, [...(by.get(f.key) ?? []), f]);
  const pays = buildPays(by);
  // a phone number counts only once a payment went to it (UPI to a mobile number: final review, Minor 8); a call-back
  // number nothing was paid to is never offered as a payee
  const suspects = fields.filter((f) => f.key === "suspect.upi" || f.key === "suspect.account" || (f.key === "suspect.phone" && !!f.payIdxs?.length));
  const accounts = by.get("suspect.account") ?? [];
  const exact = pays.length > 0 && pays.every((p) => suspects.some((s) => s.payIdxs?.includes(p.idx)));
  const unread = new Set(all.filter((f) => READ.has(f.key) && !f.confirmed).map((f) => f.key));
  const last = maskedTail(by.get("victim.account")?.[0]?.value ?? "");
  const masked = last && pb.maskedAccountLines ? { lines: pb.maskedAccountLines, last } : undefined;
  const ctx: Ctx = { by, meta, pays, suspects, accounts, exact, unread, ...(masked ? { masked } : {}) };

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
    const count = copiesOf(def, accounts.length);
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
      // a lone account nothing ties, while a payment is tied to another suspect: its payments are a guess (U5 fix round 3)
      else if (c.acct && acctPays(c).guess) extra.push("Nothing ties a payment to this account. Check which payment went to it.");
      if (accounts.length > 1) extra.push("IASC takes one report per victim-account to suspect-account pair. File each one separately.");
      const form = mk(c, `${def.id}-${i + 1}`, count > 1 ? `${def.title} (${i + 1} of ${count})` : def.title, extra);
      if (i > 0) {
        // the chronology and summary are the same in every form: shown once, the later forms point back to Form 1
        const shared = new Set(def.steps.flatMap((s) => s.fields.filter((f) => f.shared).map((f) => f.label)));
        for (const s of form.steps) for (const f of s.fields) if (shared.has(f.label) && !f.missing) f.sameAs = "Form 1";
      }
      forms.push(form);
    }
  }

  const letters = pb.letters.map((l) => {
    const o = renderTemplate(l.body, { ...ctx, inline: true });
    return { id: l.id, title: l.title, text: o.text, missing: o.missing, needs: [...o.needs, ...(l.fillIns ?? [])], lang: l.lang ?? ("en" as const) };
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
    let pending = false;
    if (d.from === "calledAt") {
      if (meta.calledAt) from = meta.calledAt;
      else {
        label = d.labelFallback ?? d.label;
        pending = true;
      }
    } else if (d.from === "scamAt") {
      const found = meta.scamAt ?? earliestPay();
      if (found) from = found;
      else {
        approx = true;
        label = `About: ${d.label} (we could not find when the money left your account, so this date is approximate)`;
      }
    }
    return { id: d.id, label, due: deadline(from, d.rule, meta.tz).toISOString(), ...(approx ? { approx } : {}), ...(pending ? { pending: true as const } : {}) };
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

/** A sealed pack's details for a document's {{verifyUrl}} / {{sealedAt}} / {{sealedAtId}}. */
export type SealFill = { verifyUrl: string; tsaTime: string; tsa: string };

const SEAL_LINE = /\{\{(?:verifyUrl|sealedAt|sealedAtId)\}\}/;

/**
 * Fills a document's seal placeholders from the sealed pack: local time first, then the UTC time and the authority.
 * Before sealing, the lines that carry them are left out (no placeholder text to copy or print); the screen lists the
 * verify link under "Needs you" instead.
 */
export function fillSeal(text: string, seal: SealFill | undefined, tz: string): string {
  if (!seal) return text.split("\n").filter((l) => !SEAL_LINE.test(l)).join("\n");
  const utc = (iso: string) => `${new Date(iso).toISOString().slice(11, 16)} UTC`;
  const en = `${formatWhen(seal.tsaTime, tz)} (${utc(seal.tsaTime)}, ${seal.tsa})`;
  const id = `${formatWhenId(seal.tsaTime, tz)} (${utc(seal.tsaTime)}, ${seal.tsa})`;
  return text.replaceAll("{{verifyUrl}}", seal.verifyUrl).replaceAll("{{sealedAtId}}", id).replaceAll("{{sealedAt}}", en);
}
