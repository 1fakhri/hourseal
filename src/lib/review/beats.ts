// The Check screen as three beats (F4), on top of applyReview (which stays the one source of field state):
//  1. "One thing doesn't match": each payment number the receipt and the chat disagree on, with both sides. The
//     user picks a side; the other side is kept on the field (`sides`) so the report can mention it.
//  2. "These match your receipt": the numbers read from the receipt (and the payee it names), confirmed as a group.
//  3. "Who did you pay?": the scammer's identifiers from the chat, each marked the scammer's or not by the user.
//     Nothing here ever marks a suspect "not the scammer's" by itself: only the user's choice removes one.
// The story and the chronology are read at the report step (storyGate), where they are used.
// Pure: state in, state out; nothing here touches storage.
import { fmt, t } from "@/i18n";
import type { Playbook } from "@/lib/playbooks/types";
import { CASE_LIKE_REASON, type ChoiceFrom, type FieldKey, type ReviewField, type Side } from "./buildFields";
import { applyReview, normalizeAmountInput, READ_AT_REPORT, removalKey, sameTarget, stableKey, type Override, type ReviewInputs, type ReviewState, type ReviewView } from "./model";
import { parseTime, type CountryCode } from "@/lib/checks/crossChecks";
import { formatAmount, formatClock, formatWhen } from "@/lib/case/format";
import { quoteSafe, REMOVED, sanitizeFreeText } from "@/lib/ai/sanitize";
import type { ChatMessage } from "@/lib/chat/parse";
import { parseAmounts } from "@/lib/ocr/receipt";

export type Use = "receipt" | "chat";
export type MismatchItem = {
  field: ReviewField;
  key: string;
  kind: "amount" | "time" | "ref";
  receipt: Side;
  chat: Side;
  chosen: Use | null;
  /** the side that now holds the value the user typed ("Neither is right"), not what we read; null when nothing was typed */
  typed: Use | null;
  /** settled on a value the receipt does not show: the receipt's own value, kept visible on the numbers beat and in
   *  the report (UI gate 2, M15) */
  differs?: string;
};
export type NumberRow = {
  field: ReviewField;
  key: string;
  /** by the user: the group confirm (or a value they typed themselves) */
  confirmed: boolean;
  edited: boolean;
  /** a check that wants a second look (shown highlighted, with its reason) */
  flagged: boolean;
  /** the AI was unavailable: the rules read this from the receipt */
  filled: boolean;
  /** a payment the AI left out (its amount row): the user says it is theirs or not; a removed one stays listed */
  pay?: { key: string; choice: PayChoice | null };
  /** a payment whose amount the chat does not state (its amount row): "How much did you send here?" (S2b). `chosen`:
   *  the amount the user said, null until then; `removed`: they said it is not their payment */
  /** `backed`: a receipt pairs with it, so "Not my payment" is not offered */
  ask?: { key: string; choices: string[]; from: ChoiceFrom[]; chosen: string | null; removed: boolean; backed: boolean };
};
export type PayChoice = "keep" | "remove";
export type SuspectChoice = "scammer" | "not";
export type SuspectRow = {
  field: ReviewField;
  key: string;
  removalKey: string;
  token?: string;
  choice: SuspectChoice | null;
  /** pre-marked "Check this": the AI or the rules were unsure, it may be a case number, or the receipt names another payee */
  check: boolean;
  caseLike: boolean;
  /**
   * a case number the tokenizer read as one ([CASE-n], nobody paid it; UI gate 2 M2): typed as a case number, with the
   * words it came with ("FIR No. MCC/2026/11842"). Never pre-answered (commit review: the scammer controls what looks
   * like a case number): a Check this question like any other, the gate waits on it
   */
  caseNumber?: { quote: string };
  /** the one question shown for a Check this row */
  question?: string;
  /** what the screen points at before the user answers (a hint, never an answer) */
  suggest: SuspectChoice | null;
};
/** A payee a receipt shows (its account or UPI ID, with the bank the same receipt names), checked in beat 2. */
export type PaidRow = { field: ReviewField; key: string; bank?: string };
export type BeatId = "mismatch" | "numbers" | "suspects";
export type Beats = {
  rules: boolean;
  mismatches: MismatchItem[];
  numbers: NumberRow[];
  /** every number is from the receipt (or the user) and none is flagged */
  allFromReceipt: boolean;
  suspects: SuspectRow[];
  /** beat 3's read-only "From your receipts" group (U10 item 2): never asked there, never counted as marked */
  paid: PaidRow[];
  done: Record<BeatId, boolean>;
  steps: Array<{ id: BeatId; done: boolean }>;
  ready: boolean;
  /** the first beat still open and how many answers it needs (`leftOut`: of them, payments asked about; `amounts`: of
   *  those, amounts the user must say) */
  gate: { kind: BeatId | null; n: number; leftOut?: number; amounts?: number };
  /** the chat has more payments than the rules protect: the Check screen says so */
  over: boolean;
  view: ReviewView;
};

/** the side a field's own source is (a typed value replaces that side's input) */
const sideOf = (f: ReviewField): Use => (f.source.kind === "receipt" ? "receipt" : "chat");

const SUSPECT = new Set<FieldKey>(["suspect.upi", "suspect.account", "suspect.phone", "suspect.name"]);
const NUMBER = new Set<FieldKey>(["payment.amount", "payment.time", "payment.ref", "victim.account", "victim.bank", "suspect.bank"]);
const KIND = { "payment.amount": "amount", "payment.time": "time", "payment.ref": "ref" } as const;

export const payeeQuestion = (receiptValue: string) => fmt(t.review.suspects.payeeQuestion, { value: receiptValue });

const inBeat2 = (f: ReviewField, view: ReviewView) =>
  !f.sides && (NUMBER.has(f.key) || (SUSPECT.has(f.key) && f.source.kind === "receipt" && !view.needsReview.has(f.id)));

export function buildBeats(inputs: ReviewInputs, state: ReviewState): Beats {
  const view = applyReview(inputs, state);
  const rules = inputs.x.provider === "rules";
  const keyOf = (f: ReviewField) => stableKey(f, view);

  const mismatches: MismatchItem[] = view.fields
    .filter((f): f is ReviewField & { sides: NonNullable<ReviewField["sides"]> } => !!f.sides && f.key in KIND)
    .map((f) => {
      const key = keyOf(f);
      const item: MismatchItem = { field: f, key, kind: KIND[f.key as keyof typeof KIND], receipt: f.sides.receipt, chat: f.sides.chat, chosen: f.chose ?? null, typed: typedSideOf(f, view.edited) };
      const differs = receiptGap(item, inputs);
      return differs ? { ...item, differs } : item;
    });

  // which beat a suspect belongs to is decided once, from the view without the user's answers (kept and removed
  // cleared): an answered question leaves needsReview, and the row must not then move into beat 2 as well
  const full = applyReview(inputs, { ...state, removed: [], kept: [] });
  const beat3 = new Set(full.fields.filter((f) => SUSPECT.has(f.key) && !inBeat2(f, full)).map((f) => stableKey(f, full)));

  const numbers: NumberRow[] = view.fields
    .filter((f) => !f.sides && (NUMBER.has(f.key) || (SUSPECT.has(f.key) && f.source.kind === "receipt" && !beat3.has(keyOf(f)))))
    .map((f) => {
      const key = keyOf(f);
      const edited = view.edited.has(f.id);
      const payKey = view.payKeys.get(f.id);
      const askKey = view.asks.get(f.id);
      return {
        field: f,
        key,
        confirmed: state.confirmed.includes(key) || (edited && f.source.kind === "user"),
        edited,
        flagged: f.status !== "ok",
        filled: rules && f.source.kind === "receipt",
        ...(payKey ? { pay: { key: payKey, choice: state.kept.includes(payKey) ? ("keep" as const) : null } } : {}),
        ...(askKey ? { ask: { key: askKey, choices: f.choices ?? [], from: fromOf(f), chosen: state.amounts?.[askKey] ?? null, removed: false, backed: f.source.kind === "receipt" } } : {}),
      };
    });
  // a payment the user said is not theirs: its amount row stays listed (as removed) so they can change their mind
  for (const [id, payKey] of full.payKeys) {
    const f = full.fields.find((y) => y.id === id);
    if (!f || !state.removed.includes(payKey)) continue;
    numbers.push({ field: f, key: stableKey(f, full), confirmed: false, edited: false, flagged: false, filled: false, pay: { key: payKey, choice: "remove" } });
  }
  for (const [id, askKey] of full.asks) {
    const f = full.fields.find((y) => y.id === id);
    // a row a receipt backs is never taken out (applyReview), so it is never listed as removed
    if (!f || !state.removed.includes(askKey) || f.source.kind === "receipt") continue;
    numbers.push({ field: f, key: stableKey(f, full), confirmed: false, edited: false, flagged: false, filled: false, ask: { key: askKey, choices: f.choices ?? [], from: fromOf(f), chosen: null, removed: true, backed: false } });
  }

  // suspects, the removed ones too (listed as "Not the scammer's" so the user can change their mind), and each
  // one's question as first asked
  const suspects: SuspectRow[] = full.fields
    .filter((f) => SUSPECT.has(f.key) && beat3.has(stableKey(f, full)))
    .map((g) => {
      const key = stableKey(g, full);
      const rk = removalKey(g, full);
      const removed = state.removed.includes(rk);
      const f = removed ? g : (view.fields.find((x) => SUSPECT.has(x.key) && keyOf(x) === key) ?? g);
      const token = full.tokens.get(g.id);
      const asked = full.needsReview.has(g.id);
      const caseLike = asked && g.reason === CASE_LIKE_REASON;
      const check = asked || !!g.sides;
      const question = g.sides ? payeeQuestion(g.sides.receipt.value) : asked ? g.reason : undefined;
      const said = (token !== undefined && state.kept.includes(token)) || (!asked && state.confirmed.includes(key));
      const caseNumber = caseLike && token && inputs.map.get(token)?.kind === "CASE" ? { quote: caseQuote(f, inputs) } : undefined;
      return {
        field: f,
        key,
        removalKey: rk,
        ...(token ? { token } : {}),
        choice: removed ? "not" : said ? "scammer" : null,
        check,
        caseLike,
        ...(caseNumber ? { caseNumber } : {}),
        ...(check && question ? { question } : {}),
        suggest: caseLike ? "not" : check ? null : "scammer",
      };
    });

  const filled = numbers.filter((r) => r.field.value.trim() && r.pay?.choice !== "remove" && !r.ask?.removed);
  const amounts = numbers.filter((r) => r.ask && r.ask.chosen === null && !r.ask.removed).length;
  const leftOut = numbers.filter((r) => r.pay && r.pay.choice === null).length + amounts;
  const done: Record<BeatId, boolean> = {
    mismatch: mismatches.every((m) => m.chosen),
    numbers: filled.every((r) => r.confirmed) && leftOut === 0,
    suspects: suspects.every((r) => r.choice !== null),
  };
  const steps = (["mismatch", "numbers", "suspects"] as const)
    .filter((id) => (id === "mismatch" ? mismatches.length : id === "numbers" ? numbers.length : suspects.length) > 0)
    .map((id) => ({ id, done: done[id] }));
  const open = steps.find((s) => !s.done)?.id ?? null;
  const n =
    open === "mismatch"
      ? mismatches.filter((m) => !m.chosen).length
      : open === "numbers"
        ? filled.filter((r) => !r.confirmed).length + leftOut
        : open === "suspects"
          ? suspects.filter((r) => r.choice === null).length
          : 0;
  // the field-level gate agrees: every number confirmed (or chosen), no unsure suspect and no left-out payment
  // undecided; only what is read at the report waits
  const fieldsDone =
    view.fields.every((f) => !view.needsConfirm.has(f.id) || f.confirmed || READ_AT_REPORT.has(f.key)) && view.needsReview.size === 0;
  return {
    rules,
    mismatches,
    numbers,
    // "These match your receipt" only when nothing in the list is flagged (a flagged row is not a match yet)
    allFromReceipt: numbers.every((r) => !r.field.value.trim() || ((r.field.source.kind === "receipt" || r.field.source.kind === "user") && !r.flagged)),
    suspects,
    paid: receiptPayees(numbers),
    done,
    steps,
    ready: !open && fieldsDone,
    gate: { kind: open, n, ...(open === "numbers" && leftOut ? { leftOut } : {}), ...(open === "numbers" && amounts ? { amounts } : {}) },
    over: view.over,
    view,
  };
}

/**
 * The scammer's accounts and UPI IDs the receipts show, as beat 2 lists them (U10 item 2): each with the bank read
 * from the same receipt, when that receipt names exactly one. Read from the rows as they are built, never re-paired:
 * a payee a question moved to beat 3 is asked there instead, so it is not here.
 */
function receiptPayees(numbers: NumberRow[]): PaidRow[] {
  const fileOfRow = (f: ReviewField) => (f.source.kind === "receipt" ? f.source.fileId : undefined);
  return numbers
    .filter((r) => (r.field.key === "suspect.account" || r.field.key === "suspect.upi") && r.field.source.kind === "receipt" && r.field.value.trim())
    .map((r) => {
      const file = fileOfRow(r.field);
      const banks = numbers.filter((b) => b.field.key === "suspect.bank" && b.field.value.trim() && fileOfRow(b.field) === file);
      return { field: r.field, key: r.key, ...(banks.length === 1 ? { bank: banks[0].field.value.trim() } : {}) };
    });
}

/** Where each amount choice was read, in the choices' order (never shorter than them); unrecorded reads neutrally. */
const fromOf = (f: ReviewField): ChoiceFrom[] => (f.choices ?? []).map((_, i) => f.choiceFrom?.[i] ?? { kind: "none" });

const cents = (v: string) => Math.round(Number(v) * 100);
/** At most this many words of a message before the amount it names. */
const QUOTE_WORDS = 6;
/**
 * The few words of a message around an amount it names ("…di kartu Ibu sebesar Rp 12.500.000"), as the chronology
 * quotes the chat: links, e-mail addresses and phone numbers taken out ("…"), then allowlisted (quoteSafe), so neither
 * the message nor the sender's name can fake a quote mark.
 */
export function amountQuote(text: string, value: string, country?: CountryCode): string {
  const hit = parseAmounts(text, country === "id" ? "ID" : country === "in" ? "IN" : undefined).find((a) => cents(a.value) === cents(value));
  let lead: string[];
  let amount = "";
  let more = false;
  if (hit) {
    amount = /^\S*\s?[\d.,]*\d/.exec(text.slice(hit.index))?.[0] ?? "";
    lead = text.slice(0, hit.index).split(/\s+/).filter(Boolean);
    more = text.slice(hit.index + amount.length).replace(/^[.,!?;:]+/, "").trim() !== "";
  } else lead = text.split(/\s+/).filter(Boolean);
  const cut = lead.length > QUOTE_WORDS;
  const words = hit ? lead.slice(-QUOTE_WORDS) : lead.slice(0, QUOTE_WORDS);
  const raw = [...words, amount].filter(Boolean).join(" ");
  const body = sanitizeFreeText(raw, { mode: "quote" })
    .text.split(REMOVED)
    .map((p) => quoteSafe(p))
    .join(" … ")
    .replace(/\s+/g, " ")
    .replace(/^ … | … $/g, "…")
    .trim();
  return `${hit && cut ? "…" : ""}${body}${more || (!hit && lead.length > QUOTE_WORDS) ? "…" : ""}`;
}

/** Where an amount choice comes from, in the user's words: "On your receipt" or "In <name>'s message, 9:16 PM: “…”". */
export function amountSource(
  from: ChoiceFrom,
  value: string,
  ctx: { byId: Map<string, ChatMessage>; victim: string; tz: string; country?: CountryCode; family?: boolean },
): string {
  const w = t.review.numbers.from;
  if (from.kind === "receipt") return w.receipt;
  if (from.kind === "ai") return w.ai;
  // no message we can point to: said neutrally, never as the AI's when no AI ran (U5 item 4)
  const m = from.kind === "chat" ? ctx.byId.get(from.messageId) : undefined;
  if (!m) return w.none;
  const vars = { time: formatClock(m.at, ctx.tz), quote: amountQuote(m.text, value, ctx.country) };
  if (ctx.victim && m.sender === ctx.victim) return fmt(ctx.family ? w.theirs : w.mine, vars);
  const name = quoteSafe(m.sender);
  return name ? fmt(w.message, { ...vars, name }) : fmt(w.other, vars);
}

const g = t.review.gate;
/** Why the primary waits, in the user's words; "" only when it doesn't. Never a silent disabled button. */
export function waitReason(b: Pick<Beats, "ready" | "gate">): string {
  if (b.ready) return "";
  const { kind, n } = b.gate;
  if (kind === "mismatch") return n > 1 ? fmt(g.mismatchMany, { n }) : g.mismatch;
  if (kind === "numbers") return b.gate.amounts ? g.amount : b.gate.leftOut ? g.leftOut : g.numbers;
  if (kind === "suspects") return n === 1 ? g.suspectsOne : fmt(g.suspects, { n });
  return g.other;
}

/** The receipt a field was read from (its own source, or its receipt side), if any. */
const fileOf = (f: ReviewField): string | undefined =>
  f.source.kind === "receipt" ? f.source.fileId : f.sides?.receipt.source.kind === "receipt" ? f.sides.receipt.source.fileId : undefined;

/**
 * The numbers by transfer when there are several (Indonesia: one receipt per transfer). A paid-to detail (account,
 * bank, name) goes with the transfer whose receipt it was read from, so no row of one transfer sits beside another's;
 * what no receipt ties to a transfer is the rest.
 */
export function numberGroups(rows: NumberRow[]): { transfers: { payIdx: number; rows: NumberRow[] }[]; rest: NumberRow[] } {
  const pays = [...new Set(rows.filter((x) => x.field.payIdx !== undefined).map((x) => x.field.payIdx!))];
  if (pays.length < 2) return { transfers: [], rest: rows };
  const payOfFile = new Map<string, number>();
  for (const x of rows) {
    const id = fileOf(x.field);
    if (x.field.payIdx !== undefined && id && !payOfFile.has(id)) payOfFile.set(id, x.field.payIdx);
  }
  const payOf = (x: NumberRow) => x.field.payIdx ?? payOfFile.get(fileOf(x.field) ?? "");
  return { transfers: pays.map((p) => ({ payIdx: p, rows: rows.filter((x) => payOf(x) === p) })), rest: rows.filter((x) => payOf(x) === undefined) };
}

/** The side holding a value the user typed for this field (it replaces its own source's side), or null. */
export const typedSideOf = (f: ReviewField, edited: ReadonlySet<string>): Use | null => (edited.has(f.id) ? sideOf(f) : null);

/** The sentence a settled mismatch takes, from the side used and the side holding a typed value: a typed value is
 *  always called the user's own, whether it was used or set aside. */
export type ChoiceWording = Use | "typedOverChat" | "typedOverReceipt" | "receiptOverTyped" | "chatOverTyped";
export function choiceWording(use: Use, typed: Use | null): ChoiceWording {
  const other: Use = use === "receipt" ? "chat" : "receipt";
  if (typed === use) return other === "chat" ? "typedOverChat" : "typedOverReceipt";
  if (typed === other) return use === "receipt" ? "receiptOverTyped" : "chatOverTyped";
  return use;
}

/** "Neither is right": the value the user typed is theirs, so it is also their choice (no second question). */
export function typeMismatch(s: ReviewState, o: Override, m: Pick<MismatchItem, "key" | "field">): ReviewState {
  return chooseMismatch(applyEdit(s, o, m.key), m, sideOf(m.field));
}

const add = (xs: string[], ...ys: string[]) => [...new Set([...xs, ...ys])];
const drop = (xs: string[], ...ys: string[]) => xs.filter((x) => !ys.includes(x));

export function chooseMismatch(s: ReviewState, m: Pick<MismatchItem, "key">, use: Use): ReviewState {
  return { ...s, choices: { ...s.choices, [m.key]: use }, confirmed: add(s.confirmed, m.key) };
}

export function clearMismatch(s: ReviewState, m: Pick<MismatchItem, "key">): ReviewState {
  const { [m.key]: _gone, ...choices } = s.choices;
  void _gone;
  return { ...s, choices, confirmed: drop(s.confirmed, m.key) };
}

/** A typed value: replaces any earlier edit of the same input; the field must be checked (or chosen) again. */
export function applyEdit(s: ReviewState, o: Override, key: string): ReviewState {
  const { [key]: _gone, ...choices } = s.choices;
  void _gone;
  return { ...s, overrides: [...s.overrides.filter((y) => !sameTarget(y, o)), o], confirmed: drop(s.confirmed, key), choices };
}

/** "Yes, these match my receipt": every number in the group is confirmed by the user. */
export function confirmNumbers(s: ReviewState, b: Pick<Beats, "numbers">): ReviewState {
  return { ...s, confirmed: add(s.confirmed, ...b.numbers.filter((r) => r.field.value.trim() && r.pay?.choice !== "remove" && !r.ask?.removed).map((r) => r.key)) };
}

/** A payment asked about: "Yes, it's mine" (it then counts like any other) or "Not my payment" (out of the report; an
 *  amount the user chose for it is dropped too). */
export function choosePayment(s: ReviewState, r: Pick<NumberRow, "pay" | "ask">, choice: PayChoice): ReviewState {
  const k = r.pay?.key ?? r.ask?.key;
  if (!k) return s;
  if (choice === "keep") return { ...s, kept: add(s.kept, k), removed: drop(s.removed, k) };
  const { [k]: _gone, ...amounts } = s.amounts ?? {};
  void _gone;
  return { ...s, removed: add(s.removed, k), kept: drop(s.kept, k), amounts };
}

/** "How much did you send here?": the amount the user chose (or typed) is the payment's, and it is theirs. */
export function chooseAmount(s: ReviewState, r: Pick<NumberRow, "ask">, value: string): ReviewState {
  if (!r.ask) return s;
  const k = r.ask.key;
  return { ...s, amounts: { ...s.amounts, [k]: value }, kept: add(s.kept, k), removed: drop(s.removed, k) };
}

export function undoNumbers(s: ReviewState, b: Pick<Beats, "numbers">): ReviewState {
  return { ...s, confirmed: drop(s.confirmed, ...b.numbers.map((r) => r.key)) };
}

export function chooseSuspect(s: ReviewState, r: Pick<SuspectRow, "key" | "removalKey" | "token">, choice: SuspectChoice): ReviewState {
  const tokens = r.token ? [r.token] : [];
  return choice === "scammer"
    ? { ...s, removed: drop(s.removed, r.removalKey), kept: add(s.kept, ...tokens), confirmed: add(s.confirmed, r.key) }
    : { ...s, removed: add(s.removed, r.removalKey), kept: drop(s.kept, ...tokens), confirmed: drop(s.confirmed, r.key) };
}

// the case keyword and its connector right before the number ("FIR No. ", "nomor laporan "), at most 24 characters back
const CASE_WORDS = /(?:^|[^\p{L}\p{N}])((?:fir|case|complaint|acknowledge?ment|ack|laporan|lp)\b[^\n]{0,24})$/iu;

/** "FIR No. MCC/2026/11842": the number with the words the chat wrote it with (else the number alone). */
export function caseQuote(f: ReviewField, inputs: Pick<ReviewInputs, "opts">): string {
  const src = f.source;
  const text = src.kind === "chat" ? ((inputs.opts.messages ?? []).find((m) => m.id === src.messageId)?.text ?? "") : "";
  const at = text.indexOf(f.value);
  if (at < 0) return f.value;
  const before = text.slice(Math.max(0, at - 32), at);
  // the last case word before the number, not an earlier one ("this case. FIR No. " gives "FIR No. ")
  let m: RegExpExecArray | null = null;
  for (let i = before.length - 1; i >= 0 && !m; i--) {
    const hit = CASE_WORDS.exec(before.slice(i));
    if (hit && hit.index === 0) m = hit;
  }
  return m ? `${m[1]}${f.value}` : f.value;
}

const RECEIPT_KEY = { amount: "amount", time: "time", ref: "ref" } as const;

/** "The amount differs from your receipt: you used ₹50,000; your receipt says ₹49,999." (UI gate 2, M15) */
export function gapLine(m: Pick<MismatchItem, "kind" | "field" | "differs">, country: CountryCode, tz: string): string {
  const show = (v: string) => (m.kind === "amount" ? formatAmount(v, country) : m.kind === "time" ? formatWhen(v, tz) : v);
  return fmt(t.review.differs, { what: t.review.differsWhat[m.kind], used: show(m.field.value), receipt: show(m.differs ?? "") });
}

/**
 * UI gate 2, M15: the receipt's own value when the user settled a mismatch on something else (the chat's value, or one
 * they typed), else undefined. Read from the receipt as OCR read it, so a value typed over the receipt side still
 * shows what the receipt says. Never a question: the report says it, the seal keeps both.
 */
export function receiptGap(m: Pick<MismatchItem, "field" | "kind" | "chosen">, inputs: Pick<ReviewInputs, "receipts" | "opts">): string | undefined {
  if (!m.chosen) return undefined;
  const src = [m.field.sides?.receipt.source, m.field.source].find((x) => x?.kind === "receipt");
  const fileId = src?.kind === "receipt" ? src.fileId : undefined;
  const slot = inputs.receipts.find((r) => r.fileId === fileId) ?? (inputs.receipts.length === 1 ? inputs.receipts[0] : undefined);
  const raw = slot?.fields[RECEIPT_KEY[m.kind]]?.value?.trim();
  if (!raw) return undefined;
  const used = m.field.value.trim();
  if (m.kind === "amount") {
    const cents = (v: string) => Math.round(Number(normalizeAmountInput(v, inputs.opts.country) ?? NaN) * 100);
    const a = cents(raw);
    return Number.isFinite(a) && a !== cents(used) ? (normalizeAmountInput(raw, inputs.opts.country) ?? raw) : undefined;
  }
  if (m.kind === "time") {
    const a = parseTime(raw, inputs.opts.tz);
    const b = parseTime(used, inputs.opts.tz);
    return a !== null && (b === null || Math.abs(a - b) >= 60_000) ? raw : undefined;
  }
  return raw.replace(/\s+/g, "") !== used.replace(/\s+/g, "") ? raw : undefined;
}

/** The group answer for the rows nobody was unsure about; a Check this row always waits for its own answer. */
export function confirmSuggested(s: ReviewState, b: Pick<Beats, "suspects">): ReviewState {
  return b.suspects.filter((r) => !r.check && r.choice === null).reduce((acc, r) => chooseSuspect(acc, r, "scammer"), s);
}

/**
 * "I've read it" at the report: the story and the chronology in one tap. In the rules fallback the story is the
 * user's own words: reading the rules' quotes does not stand in for it, so only the chronology is marked read.
 */
export function readStory(s: ReviewState, view: ReviewView, { rules }: { rules: boolean }): ReviewState {
  const keys = view.fields
    .filter((f) => f.key === "scam.timeline" || f.key === "scam.type" || (f.key === "scam.narrative" && !rules && !f.ownWords))
    .map((f) => stableKey(f, view));
  return { ...s, confirmed: add(s.confirmed, ...keys) };
}

/**
 * "Leave the story out for now": the story becomes the user's own empty text (confirmed), so nothing waits on it and
 * the letters leave the section out. Writing it later (Edit) replaces it.
 */
export function leaveStoryOut(s: ReviewState, view: ReviewView): ReviewState {
  const story = view.fields.find((f) => f.key === "scam.narrative");
  if (!story) return s;
  const o: Override = { t: "field", id: story.id, value: "" };
  return applyEdit(s, o, stableKey(story, view));
}

const USES: Record<string, RegExp> = { "scam.narrative": /\{scam\.narrative\b/, "scam.timeline": /\{meta\.timeline\b/, "scam.type": /\{scam\.type\b/ };
/**
 * What the report still needs before the story goes out: the unread texts and the letters that carry them (their
 * copy and download wait). Sealing never waits on the story: the seal covers the files, not the prose.
 */
export function storyGate(pb: Pick<Playbook, "letters">, fields: ReviewField[]): { pending: ReviewField[]; blockedLetters: Set<string> } {
  const pending = fields.filter((f) => READ_AT_REPORT.has(f.key) && !f.confirmed);
  const blockedLetters = new Set(pb.letters.filter((l) => pending.some((f) => USES[f.key]?.test(l.body))).map((l) => l.id));
  return { pending, blockedLetters };
}
