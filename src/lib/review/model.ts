// The review screen's model, on top of buildReviewFields (which it never changes):
//  - composePayments: the payment rows, rules first (security review gate 2, H-1): one per payment the rules read
//    from the victim's own messages, with its own amount, time and messages; a payment only the AI reported is
//    its own row, asked; the receipt pairs with a rules row by its own values (pairReceipt in buildFields).
//  - buildFieldsForReceipts: buildReviewFields takes one receipt; with several (Indonesia: one per transfer)
//    it runs once per receipt and keeps, for each payment and each suspect, the run whose receipt belongs to it.
//    Each receipt's payee name becomes that account's holder name, and an account paid from a receipt points
//    at that receipt, so the playbook pairs bank, account and holder by source (one IASC form per pair).
//  - assignPayees: a payment a receipt backs went to the payee that receipt shows (the chat's other suggestion stays a
//    suspect, asked about); a payment with no destination takes its receipt's payee, so the report names one payee.
//  - applyReview: the user's edits (as overrides of the inputs, so every deterministic check re-runs),
//    removed suspects, kept suspects and confirmations (by keys that survive a rebuild) -> the fields. A row only the
//    AI reported that copies a receipt's payment (its reference and amount: receiptCopies) is left out.
// Pure: nothing here touches storage or the network.
import { usableAsIndonesian } from "@/lib/ai/language";
import { rulesExtract } from "@/lib/ai/rules";
import { SCAM_TYPES, type ExtractionInput, type ExtractionResult, type ScamType } from "@/lib/ai/schema";
import { parseTime, zoneOffsetMs, type CountryCode } from "@/lib/checks/crossChecks";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import type { ChatMessage } from "@/lib/chat/parse";
import { digitsOf } from "@/lib/privacy/detect";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { maskIds, privateIds } from "./maskIds";
import { AI_TEXT, AI_UNSURE_REASON, buildReviewFields, pairReceipt, type BuildOptions, type FieldKey, type Pay, type ReviewField } from "./buildFields";

export type ReceiptInput = { fileId: string; fields: ReceiptFields };
export type ReviewInputs = {
  x: ExtractionResult;
  /** the tokenized input the extraction was made from (stored with it): rulePayments are recomputed from it when missing */
  input?: ExtractionInput;
  receipts: ReceiptInput[];
  map: TokenMap;
  opts: Omit<BuildOptions, "receiptFileId">;
};

type ReceiptKey = keyof ReceiptFields;
export type Override =
  | { t: "receipt"; fileId: string; key: ReceiptKey; value: string }
  | { t: "payment"; idx: number; key: "amount" | "at"; value: string }
  | { t: "token"; token: string; value: string }
  | { t: "scamType"; value: ScamType }
  | { t: "field"; id: string; value: string };

export type ReviewState = {
  overrides: Override[];
  confirmed: string[]; // stable keys (see stableKey)
  removed: string[]; // suspect tokens the user said are not the scammer's
  kept: string[]; // suspect tokens the user said are the scammer's
  /** a mismatch's stable key -> the side the user chose (saved before F4: absent; a confirmed mismatch then means the receipt) */
  choices: Record<string, "receipt" | "chat">;
  /** a payment's key (paymentKey) -> the amount the user said they sent, for a row that asked "How much did you send
   *  here?" (saved before S2b: absent) */
  amounts?: Record<string, string>;
};
export const emptyReviewState = (): ReviewState => ({ overrides: [], confirmed: [], removed: [], kept: [], choices: {}, amounts: {} });

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** A stored review state of any age (or none, or damaged) as the current shape: missing parts default to empty. */
export function normalizeReviewState(raw: unknown): ReviewState {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const choices: ReviewState["choices"] = {};
  if (o.choices && typeof o.choices === "object" && !Array.isArray(o.choices))
    for (const [k, v] of Object.entries(o.choices as Record<string, unknown>)) if (v === "receipt" || v === "chat") choices[k] = v;
  const amounts: Record<string, string> = {};
  if (o.amounts && typeof o.amounts === "object" && !Array.isArray(o.amounts))
    for (const [k, v] of Object.entries(o.amounts as Record<string, unknown>)) if (typeof v === "string" && /^\d{1,13}(?:\.\d{1,2})?$/.test(v)) amounts[k] = v;
  return {
    overrides: Array.isArray(o.overrides) ? (o.overrides as Override[]).filter((x) => !!x && typeof x === "object" && "t" in x) : [],
    confirmed: strings(o.confirmed),
    removed: strings(o.removed),
    kept: strings(o.kept),
    choices,
    amounts,
  };
}

export type ReviewView = {
  fields: ReviewField[];
  /** field id -> the token behind it (suspects, chat references) */
  tokens: Map<string, string>;
  /** numbers the user must confirm against the screenshot */
  needsConfirm: Set<string>;
  /** suspects the AI was unsure of: the user keeps or removes them */
  needsReview: Set<string>;
  /** fields whose value the user changed */
  edited: Set<string>;
  /** a payment the AI left out (its amount field id) -> the key its keep / remove is stored under (paymentKey) */
  payKeys: Map<string, string>;
  /** a payment whose amount the chat does not state (its amount field id) -> its key; the user says how much (S2b) */
  asks: Map<string, string>;
  /** the chat has more victim payments than the rules protect (MAX_RULE_PAYMENTS): the Check screen says so */
  over: boolean;
};

/** Texts the user reads (confirms) at the report, not in the Check beats: the AI's story and chronology, and a scam type
 *  the AI and the rules disagree on. */
export const READ_AT_REPORT = new Set<FieldKey>([...AI_TEXT, "scam.type"]);

/** Where "Yes, it's mine" / "Not my payment" for a payment the AI left out is stored (kept / removed): its chat messages,
 *  which survive rebuilds and edits of its amount or time. */
export function paymentKey(p: Pay): string {
  const ids = p.sourceIds.filter(isMsg);
  // a row only the AI reported is keyed by its amount too: two of them may cite the same message (and two alike by
  // their order); a second amount of one message by its place in it
  if (p.origin === "ai") return `ai@${ids.join(",")}@${p.amount}${p.currency}${p.aiSeq ? `#${p.aiSeq}` : ""}`;
  return `payment@${ids.length ? ids.join(",") : `${p.amount}${p.currency}`}${p.part ? `#${p.part}` : ""}`;
}

const SUSPECT_LOOP = new Set<FieldKey>(["suspect.upi", "suspect.account", "suspect.phone", "suspect.name"]);
const isMsg = (id: string) => /^m\d+$/.test(id);
const REF_KINDS = new Set(["REF", "UTR", "ACC"]);
const TO_KINDS = new Set(["UPI", "ACC", "PH", "CASE"]);

/**
 * The payment rows, rules first (security review gate 2, H-1). Each payment the deterministic rules read from the
 * victim's own messages (`rulePayments`, computed on the server; a rules result's own payments) is the only source of
 * its row: amount, currency, time and messages come from it alone. A model payment citing that message may add a
 * reference or payee token, and only one whose value that message itself states. The review never settles an amount or
 * a payment silently when the evidence disagrees or is indirect (S2b):
 * - a model payment that cites a rules row's message is matched to it (one to one) only when it states that row's
 *   amount (or, citing the receipt, the receipt's own amount, which the receipt row shows anyway); one stating another
 *   amount, or a second one for the same row, is its own row, asked as "Only the AI found this payment";
 * - a rules row whose amount was borrowed from another message asks how much was sent (`amountAsk`: the borrowed
 *   amount, the requests' amounts and every amount a model payment citing it states), even when a receipt pairs with it
 *   (re-check X1: the scammer chooses the borrowed amount, so it can be set to the receipt's): the receipt's amount is
 *   then offered first;
 * - a second amount one message names (`part`) is asked; a rules row no model payment cites is asked as left out.
 * A model payment citing no rules message is its own row, asked; one citing only the receipt is the receipt, which is
 * always shown on its own. The receipt pairs with a rules row by the receipt's own values (pairReceipt). Fails closed:
 * any result but the rules' own is a model's; one stored without rulePayments (before fix round 3) has them recomputed
 * on the device from the tokenized input it was extracted from, and when that is not stored either, every model
 * payment is a row only the AI found.
 */
export function composePayments(
  x: ExtractionResult,
  messages: ChatMessage[],
  map: TokenMap,
  input?: ExtractionInput,
  /** the receipts' own amounts: a model figure copied from one is not a payment of its own */
  receiptAmounts: string[] = [],
): ExtractionResult {
  const modelPath = x.provider !== "rules";
  const origin = "rules" as const;
  const own = <P extends Pay>(ps: P[]) => ps.filter((p) => p.sourceIds.some(isMsg));
  const recomputed = modelPath && !x.rulePayments && input ? rulesExtract(input) : undefined;
  const rules = !modelPath ? own(x.payments) : x.rulePayments ? own(x.rulePayments) : recomputed ? own(recomputed.payments) : [];
  const over = !!(x.rulePaymentsOver ?? recomputed?.rulePaymentsOver);
  const model = modelPath ? x.payments : [];
  const byId = new Map(messages.map((m) => [m.id, m]));
  const stated = (tok: string | undefined, ids: string[], kinds: Set<string>) => {
    const e = tok ? map.get(tok) : undefined;
    if (!e || !kinds.has(e.kind) || !e.value.trim()) return false;
    const d = digitsOf(e.value);
    return ids.some((i) => {
      const t = byId.get(i)?.text ?? "";
      return d.length >= 6 ? digitsOf(t).includes(d) : t.toLowerCase().includes(e.value.trim().toLowerCase());
    });
  };
  const idsOf = (r: Pay) => r.sourceIds.filter(isMsg);
  // the victim's own message: a borrowed row's ids are [the scammer's request, the victim's "I have transferred"], and a
  // reference only counts when the victim's message states it (re-check X3)
  const victimIdsOf = (r: Pay) => (r.amountBorrowed ? idsOf(r).slice(-1) : idsOf(r));
  const cites = (m: Pay, r: Pay) => idsOf(r).some((i) => m.sourceIds.includes(i));
  // which model payment each rules row takes as its own (same amount, one to one, in the model's order)
  const taken = new Set<number>();
  const matched = new Set<number>();
  model.forEach((m, mi) => {
    if (!m.sourceIds.some(isMsg)) return;
    const sameAmount = (r: Pay) =>
      cents(m.amount) === cents(r.amount) || (m.sourceIds.some(isReceiptId) && receiptAmounts.some((a) => cents(a) === cents(m.amount)));
    const j = rules.findIndex((r, j) => !taken.has(j) && r.currency === m.currency && cites(m, r) && sameAmount(r));
    if (j < 0) return;
    taken.add(j);
    matched.add(mi);
  });
  const rows: Pay[] = rules.map((r) => {
    const ids = idsOf(r);
    const citing = model.filter((m) => cites(m, r));
    const refToken = r.refToken ?? citing.map((m) => m.refToken).find((t) => stated(t, victimIdsOf(r), REF_KINDS));
    const toToken = r.toToken ?? citing.map((m) => m.toToken).find((t) => stated(t, ids, TO_KINDS));
    const ask = r.amountBorrowed
      ? uniqAmounts([r.amount, ...(r.amountChoices ?? []), ...citing.filter((m) => m.currency === r.currency).map((m) => m.amount)]).sort((a, b) => cents(b) - cents(a))
      : undefined;
    return {
      amount: r.amount,
      currency: r.currency,
      ...(r.at ? { at: r.at } : {}),
      ...(toToken ? { toToken } : {}),
      ...(refToken ? { refToken } : {}),
      sourceIds: ids,
      origin,
      ...(r.part ? { part: r.part } : {}),
      ...(ask ? { amountBorrowed: true as const, amountAsk: ask } : {}),
      ...((modelPath && !citing.length) || r.part ? { needsReview: true as const } : {}),
    };
  });
  const seen = new Map<string, number>();
  const aiRows: Pay[] = model
    .filter((m, mi) => !matched.has(mi) && m.sourceIds.some(isMsg))
    .map((m) => {
      const row: Pay = {
        amount: m.amount,
        currency: m.currency,
        ...(m.at ? { at: m.at } : {}),
        ...(m.toToken ? { toToken: m.toToken } : {}),
        ...(m.refToken ? { refToken: m.refToken } : {}),
        sourceIds: m.sourceIds.filter(isMsg),
        origin: "ai" as const,
        needsReview: true as const,
      };
      // two alike (same messages and amount) are two rows, each with its own keep / remove
      const k = paymentKey(row);
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      return n ? { ...row, aiSeq: n } : row;
    });
  const { rulePaymentsOver: _o, ...rest } = x;
  void _o;
  return { ...rest, payments: [...rows, ...aiRows], ...(over ? { rulePaymentsOver: true as const } : {}) };
}

const cents = (v: string) => Math.round(Number(v) * 100);
const isReceiptId = (id: string) => id.startsWith("receipt.");
/** Amounts once each (by value), in order. */
const uniqAmounts = (xs: string[]) => xs.filter((a, i) => xs.findIndex((b) => cents(b) === cents(a)) === i);

/**
 * An Indonesian case's forms are in Bahasa Indonesia throughout (U4 item 4). The model is asked to write the story and
 * the chronology in Indonesian; what does not read as Indonesian (usableAsIndonesian: a positive signal in every
 * sentence, U5 item 2) is not used, whatever the user reads:
 * - a chronology with such a summary is replaced by the rules' chronology (the chat quoted, with the Indonesian
 *   attribution the renderer writes), recomputed from the tokenized input; without the input, those events go;
 * - such a story is dropped: the user writes the story in their own words, as in the rules fallback (`ownWords`).
 * Quoted chat lines are the evidence as written and are never judged by language. Mutates `x` (a clone).
 */
function indonesianOnly(x: ExtractionResult, input?: ExtractionInput): void {
  if (x.provider === "rules") return;
  const notIndonesian = (text: string) => !usableAsIndonesian(text);
  if (x.timeline.some((e) => !e.quoted && notIndonesian(e.summary)))
    x.timeline = input ? rulesExtract(input).timeline : x.timeline.filter((e) => e.quoted || !notIndonesian(e.summary));
  if (notIndonesian(x.narrative)) x.narrative = "";
}

/**
 * The AI's story and chronology as the report will carry them (still tokenized): after the Indonesian language gate
 * (indonesianOnly), as applyReview applies it. The story check reads these, never the raw extraction: text the gate
 * dropped is in no letter, so it can't raise a note (final review, Minor 3).
 */
export function reportTexts(inputs: Pick<ReviewInputs, "x" | "input" | "opts">): Pick<ExtractionResult, "narrative" | "timeline"> {
  const x: ExtractionResult = { ...inputs.x, timeline: [...inputs.x.timeline] };
  if (inputs.opts.country === "id") indonesianOnly(x, inputs.input);
  return { narrative: x.narrative, timeline: x.timeline };
}

/**
 * Which payment each receipt belongs to, in receipt order: by the receipt's own values, one payment per receipt (H-1);
 * -1 when it pairs with none. The one pairing behind both "Paid to" (assignPayees) and the fields
 * (buildFieldsForReceipts), run on the values as the user edited them (U5 item 1).
 */
export function pairReceipts(payments: Pay[], receipts: ReceiptInput[], opts: Pick<BuildOptions, "tz" | "messages">): number[] {
  const taken = new Set<number>();
  return receipts.map((r) => {
    const i = pairReceipt(payments, r.fields, opts, taken);
    if (i >= 0) taken.add(i);
    return i;
  });
}

/**
 * Rows only the AI reported that are the same payment as a receipt's own row (U9: the model reported the receipt's
 * transfer twice, and the copy was asked as "Only the AI found this payment"). The same payment: the receipt's
 * reference (6 digits or more) is the row's, read from the messages it cites or from its own reference token, and its
 * amount and currency are the receipt's. Every receipt that has an amount and a reference shows a row of its own (the
 * payment it pairs with, or its own row), so the copy adds nothing to the report.
 * Folding only removes the copy's fields (like "Not my payment"); it never pairs, merges or writes anything into the
 * receipt's row (security review gate 2, H-1). That row is built without it anyway: a row only the AI reported never
 * pairs with a receipt (pairReceipt) and is never a chat reference that could hide the receipt's mismatch. An AI-only
 * row that shares only the amount, or names another reference, is still asked about.
 */
function receiptCopies(payments: Pay[], receipts: ReceiptInput[], map: TokenMap, messages: ChatMessage[]): Set<number> {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const backed = receipts.flatMap(({ fields: r }) => {
    const ref = digitsOf(r.ref?.value ?? "");
    return ref.length >= 6 && r.amount ? [{ ref, amount: r.amount.value, cur: r.currency?.value }] : [];
  });
  const copies = new Set<number>();
  payments.forEach((p, i) => {
    if (p.origin !== "ai") return;
    const tokenRef = p.refToken ? digitsOf(map.get(p.refToken)?.value ?? "") : "";
    const cited = p.sourceIds.filter(isMsg).map((id) => digitsOf(byId.get(id)?.text ?? ""));
    const same = (b: (typeof backed)[number]) =>
      cents(p.amount) === cents(b.amount) &&
      (!b.cur || !/^(INR|IDR)$/.test(b.cur) || p.currency === b.cur) &&
      (tokenRef === b.ref || cited.some((d) => d.includes(b.ref)));
    if (backed.some(same)) copies.add(i);
  });
  return copies;
}

const KINDS_TO = new Set(["UPI", "ACC", "PH", "CASE"]);
/**
 * Who each payment went to, as the report says it ("Paid to", "I paid to …").
 * - A payment a receipt belongs to (pairReceipts, on the values as the user edited them; U5 item 1) went to the
 *   payee that receipt shows: its UPI ID, account or phone token (U4 item 1). A destination the chat suggested instead
 *   (the scammer's earlier "pay to …", read by the rules or a model) is kept as `chatTo`: it stays a suspect of its own,
 *   asked about against the receipt, and is never presented as where the money went.
 * - A receipt that pairs with none is a payment row of its own: its payee is added as a suspect, so that row is tied.
 * - Without the pairing options only (an older caller): a payment with no destination that a receipt still belongs to
 *   (same reference, or the only payment and the only receipt) takes that receipt's payee.
 * The receipt's payee is added as a suspect when missing.
 */
export function assignPayees(
  x: ExtractionResult,
  receipts: ReceiptInput[],
  map: TokenMap,
  opts?: Pick<BuildOptions, "tz" | "messages">,
): ExtractionResult {
  if (!receipts.length) return x;
  const payments: Pay[] = x.payments.map((p) => ({ ...p }));
  const suspects = [...x.suspects];
  // the receipt's payee as a token: the same value first, across the whole map; a UPI ID ("9876543210@ybl") is only
  // ever its own value, never a phone or account token with the same digits (final review, Important 1; buildFields'
  // sameValue refuses the same); the digit fallback is for an account or phone number written another way only
  const tokenFor = (value: string) => {
    const v = value.trim().toLowerCase();
    const exact = [...map].find(([, e]) => KINDS_TO.has(e.kind) && e.value.trim().toLowerCase() === v)?.[0];
    if (exact || v.includes("@")) return exact;
    const d = digitsOf(value);
    return d.length >= 6 ? [...map].find(([, e]) => (e.kind === "ACC" || e.kind === "PH") && digitsOf(e.value) === d)?.[0] : undefined;
  };
  const ensureSuspect = (token: string, sourceIds: string[]) => {
    const kind = map.get(token)?.kind;
    if (kind && KINDS_TO.has(kind) && !suspects.some((s) => s.token === token)) suspects.push({ token, kind: kind as "UPI" | "ACC" | "PH" | "CASE", sourceIds });
  };
  /** the receipt's payee token and the receipt key it was read from */
  const payeeOf = (r: ReceiptInput): { token: string; key: "payee" | "account" } | undefined => {
    for (const k of ["payee", "account"] as const) {
      const v = r.fields[k]?.value;
      const token = v ? tokenFor(v) : undefined;
      if (token) return { token, key: k };
    }
    return undefined;
  };
  // the receipts' own payments first: the pairing the fields are built with (pairReceipts, buildFieldsForReceipts)
  const backed = new Set<number>();
  const paired = opts ? pairReceipts(payments, receipts, opts) : null;
  if (paired) {
    for (const [k, r] of receipts.entries()) {
      const i = paired[k];
      if (i < 0) {
        // a receipt that pairs with no payment is a payment row of its own (buildFields): its payee is a suspect, so
        // that row is tied to the payee it shows, never left to a guess (U5 fix round 1)
        const to = r.fields.amount || r.fields.time || r.fields.ref ? payeeOf(r) : undefined;
        if (to) ensureSuspect(to.token, [`receipt.${to.key}`]);
        continue;
      }
      const to = payeeOf(r);
      if (!to) continue;
      backed.add(i);
      const p = payments[i];
      const chat = p.toToken && p.toToken !== to.token ? p.toToken : undefined;
      payments[i] = { ...p, toToken: to.token, ...(chat ? { chatTo: chat } : {}) };
      ensureSuspect(to.token, [`receipt.${to.key}`]);
      if (chat) ensureSuspect(chat, p.sourceIds.length ? p.sourceIds.slice(0, 20) : ["receipt.payee"]);
    }
  }
  payments.forEach((p, i) => {
    if (backed.has(i)) return;
    // a destination the model gave but did not list as a suspect is one (the report pairs payee and payment by it)
    if (p.toToken) return ensureSuspect(p.toToken, p.sourceIds.length ? p.sourceIds.slice(0, 20) : ["receipt.payee"]);
    // the pairing is known: a payment no receipt pairs with keeps no destination (one pairing, never a second rule that
    // would tie an un-paired receipt's payee to it: U5 fix round 1). The rest is for a caller without it.
    if (paired) return;
    const refDigits = p.refToken ? digitsOf(map.get(p.refToken)?.value ?? "") : "";
    const r =
      receipts.find((y) => refDigits.length >= 6 && y.fields.ref && digitsOf(y.fields.ref.value) === refDigits) ??
      (payments.length === 1 && receipts.length === 1 ? receipts[0] : undefined);
    const to = r ? payeeOf(r) : undefined;
    if (!to) return;
    payments[i] = { ...p, toToken: to.token };
    ensureSuspect(to.token, [`receipt.${to.key}`]);
  });
  return { ...x, payments, suspects };
}

const normName = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
/**
 * Ties suspects to their receipts: an account the payment from a receipt went to points at that receipt's account
 * box, and each receipt's payee name is a holder name with that receipt as its source (re-using a suspect name with
 * the same value). Extra names go after the AI's suspects, so suspect positions still match the extraction.
 */
function attachReceipts(fields: ReviewField[], x: ExtractionResult, receipts: ReceiptInput[], removedNames: string[] = []): ReviewField[] {
  if (!receipts.length) return fields;
  const out = fields.map((f) => ({ ...f }));
  const payFile = new Map<number, string>();
  for (const f of out) if (f.key.startsWith("payment.") && f.source.kind === "receipt" && f.payIdx !== undefined && !payFile.has(f.payIdx)) payFile.set(f.payIdx, f.source.fileId);
  const toReceipt = (f: ReviewField, r: ReceiptInput, key: keyof ReceiptFields) => {
    const bbox = r.fields[key]?.bbox;
    f.source = { kind: "receipt", fileId: r.fileId, ...(bbox ? { bbox } : {}) };
  };
  const loop = out.filter((f) => SUSPECT_LOOP.has(f.key));
  x.suspects.forEach((s, j) => {
    const f = loop[j];
    if (!f || s.kind !== "ACC") return;
    let fid: string | undefined;
    for (const [p, id] of payFile) if (x.payments[p]?.toToken === s.token) fid = id;
    const r = receipts.find((y) => y.fileId === fid);
    if (r?.fields.account && digitsOf(r.fields.account.value) === digitsOf(f.value)) toReceipt(f, r, "account");
  });
  const extras: ReviewField[] = [];
  for (const r of receipts) {
    const v = r.fields.payeeName?.value?.trim();
    if (!v || /\d|@/.test(v)) continue;
    // the user removed this name (as the AI's suspect): the receipt does not bring it back
    if (removedNames.some((n) => normName(n) === normName(v))) continue;
    const same = [...out, ...extras].find((f) => f.key === "suspect.name" && normName(f.value) === normName(v));
    if (same) {
      toReceipt(same, r, "payeeName");
      // printed on the user's own receipt as the payee: the receipt's word, not the AI's alone (U6 item 8; the rules
      // find only the first receipt's name, as the request carries only that one)
      if (same.reason === AI_UNSURE_REASON) {
        delete same.reason;
        same.status = "ok";
      }
      continue;
    }
    const bbox = r.fields.payeeName?.bbox;
    extras.push({ id: "suspect.name", key: "suspect.name", label: "Name the scammer used", value: v, source: { kind: "receipt", fileId: r.fileId, ...(bbox ? { bbox } : {}) }, status: "ok", confirmed: true });
  }
  let at = -1;
  out.forEach((f, i) => {
    if (SUSPECT_LOOP.has(f.key)) at = i;
  });
  if (at < 0) at = out.findIndex((f) => !f.key.startsWith("payment.")) - 1;
  if (at < -1) at = out.length - 1;
  out.splice(at + 1, 0, ...extras);
  return reId(out);
}

const reId = (fields: ReviewField[]): ReviewField[] => {
  const total = new Map<string, number>();
  for (const f of fields) total.set(f.key, (total.get(f.key) ?? 0) + 1);
  const seen = new Map<string, number>();
  return fields.map((f) => {
    const n = (seen.get(f.key) ?? 0) + 1;
    seen.set(f.key, n);
    return { ...f, id: total.get(f.key)! > 1 ? `${f.key}:${n}` : f.key };
  });
};

const fromReceipt = (f: ReviewField, fileId: string) => f.source.kind === "receipt" && f.source.fileId === fileId;

export function buildFieldsForReceipts(
  x: ExtractionResult,
  receipts: ReceiptInput[],
  map: TokenMap,
  opts: ReviewInputs["opts"],
  /** names the user removed as suspects: a receipt's payee name equal to one is not re-added */
  removedNames: string[] = [],
): ReviewField[] {
  const pays = pairReceipts(x.payments, receipts, opts);
  if (receipts.length <= 1) {
    return attachReceipts(
      buildReviewFields(x, receipts[0]?.fields ?? null, map, { ...opts, ...(receipts[0] ? { receiptFileId: receipts[0].fileId, receiptPay: pays[0] } : {}) }),
      x,
      receipts,
      removedNames,
    );
  }
  const runs = receipts.map((r, k) => buildReviewFields(x, r.fields, map, { ...opts, receiptFileId: r.fileId, receiptPay: pays[k] }));
  const n = x.payments.length;

  // which payment each receipt belongs to (first claim wins; a second claim becomes its own payment)
  const owner = new Map<number, number>();
  const extra: ReviewField[][] = [];
  const ownRows = new Map<number, number>(); // extra row -> the run of the receipt that paired with no payment
  runs.forEach((fs, ri) => {
    const mine = fs.filter((f) => f.key.startsWith("payment.") && fromReceipt(f, receipts[ri].fileId));
    const idx = mine[0]?.payIdx;
    if (idx === undefined) return;
    if (idx >= n) {
      ownRows.set(n + extra.length, ri);
      extra.push(fs.filter((f) => f.payIdx === idx));
    }
    else if (!owner.has(idx)) owner.set(idx, ri);
    else {
      const note = "This receipt seems to be for the same payment as another receipt. Check it is not a duplicate.";
      extra.push(
        fs
          .filter((f) => f.payIdx === idx && fromReceipt(f, receipts[ri].fileId))
          .map((f) => ({ ...f, status: f.status === "mismatch" ? f.status : "needs-check", reason: f.reason ?? note, notes: [...(f.notes ?? []), note] })),
      );
    }
  });

  const payments: ReviewField[] = [];
  for (let p = 0; p < n; p++) payments.push(...runs[owner.get(p) ?? 0].filter((f) => f.key.startsWith("payment.") && f.payIdx === p));
  extra.forEach((group, k) => payments.push(...group.map((f) => ({ ...f, payIdx: n + k }))));

  // suspects: the run whose receipt paid that suspect cross-checked it (and used that receipt's bank)
  const runOfToken = (token: string) => {
    for (const [p, ri] of owner) if (x.payments[p]?.toToken === token) return ri;
    return -1;
  };
  const suspects: ReviewField[] = [];
  const loop = (fs: ReviewField[]) => fs.filter((f) => SUSPECT_LOOP.has(f.key));
  const accountOrder = new Map<number, number>(); // run -> position of its account among the suspects
  x.suspects.forEach((s, j) => {
    const ri = runOfToken(s.token);
    const f = loop(runs[ri >= 0 ? ri : 0])[j];
    // a receipt that paired with no payment is its own row (n + k here, n in its run): tied to the payee it shows
    const payIdxs = [...(f.payIdxs ?? []).filter((i) => i < n), ...[...ownRows].filter(([, r]) => loop(runs[r])[j]?.payIdxs?.includes(n)).map(([row]) => row)];
    const { payIdxs: _p, ...rest } = f;
    void _p;
    suspects.push(payIdxs.length ? { ...rest, payIdxs } : rest);
    if (ri >= 0 && s.kind === "ACC" && !accountOrder.has(ri)) accountOrder.set(ri, j);
  });

  // one bank per receipt, ordered like the accounts they paid
  const banks = runs
    .map((fs, ri) => ({ f: fs.find((f) => f.key === "suspect.bank" && fromReceipt(f, receipts[ri].fileId)), order: accountOrder.get(ri) ?? 1e6 + ri }))
    .filter((b): b is { f: ReviewField; order: number } => !!b.f)
    .sort((a, b) => a.order - b.order)
    .map((b) => b.f);

  const uniqueBy = (fs: ReviewField[], key: (f: ReviewField) => string) => {
    const seen = new Set<string>();
    return fs.filter((f) => (seen.has(key(f)) ? false : (seen.add(key(f)), true)));
  };
  const victimAccounts = uniqueBy(
    runs.flatMap((fs) => fs.filter((f) => f.key === "victim.account")),
    (f) => digitsOf(f.value) || f.value.trim().toLowerCase(),
  );
  let victimBanks = runs.flatMap((fs) => fs.filter((f) => f.key === "victim.bank"));
  if (victimBanks.some((f) => f.value.trim())) victimBanks = victimBanks.filter((f) => f.value.trim());
  victimBanks = uniqueBy(victimBanks, (f) => f.value.trim().toLowerCase());

  const rest = runs[0].filter((f) => ["scam.type", "scam.narrative", "scam.timeline", "receipt.dropped"].includes(f.key));
  return attachReceipts(reId([...payments, ...suspects, ...banks, ...victimAccounts, ...victimBanks, ...rest]), x, receipts, removedNames);
}

const RECEIPT_KEY: Partial<Record<FieldKey, ReceiptKey>> = {
  "payment.amount": "amount",
  "payment.time": "time",
  "payment.ref": "ref",
  "suspect.bank": "bank",
  "victim.account": "payerAccount",
};

const GAP_KEY: Partial<Record<FieldKey, "amount" | "time" | "ref">> = { "payment.amount": "amount", "payment.time": "time", "payment.ref": "ref" };
/**
 * UI gate 2, M15: the receipt's own value when the user settled a mismatch on something else (the chat's value, or one
 * they typed over the chat), else undefined. Read from the receipts as the user corrected them (`receipts`: applyReview's
 * edited copy, as the story check reads them): the user's correction wins over the OCR reading (final review residual
 * M15, reversing UI gate 2's rule), so a signed letter never states a reading the user replaced; the receipt image stays
 * in the pack. Never a question: the Check screen and the report show it, the letter says it (renderPlaybook), the seal
 * keeps both. `used`: the value the field now has.
 */
export function receiptSaid(f: Pick<ReviewField, "key" | "source" | "sides">, used: string, receipts: ReceiptInput[], opts: Pick<ReviewInputs["opts"], "country" | "tz">): string | undefined {
  const kind = GAP_KEY[f.key];
  if (!kind) return undefined;
  const src = [f.sides?.receipt.source, f.source].find((x) => x?.kind === "receipt");
  const fileId = src?.kind === "receipt" ? src.fileId : undefined;
  const slot = receipts.find((r) => r.fileId === fileId) ?? (receipts.length === 1 ? receipts[0] : undefined);
  const raw = slot?.fields[kind]?.value?.trim();
  if (!raw) return undefined;
  const v = used.trim();
  if (kind === "amount") {
    const c = (x: string) => Math.round(Number(normalizeAmountInput(x, opts.country) ?? NaN) * 100);
    const a = c(raw);
    return Number.isFinite(a) && a !== c(v) ? (normalizeAmountInput(raw, opts.country) ?? raw) : undefined;
  }
  if (kind === "time") {
    const a = parseTime(raw, opts.tz);
    const b = parseTime(v, opts.tz);
    return a !== null && (b === null || Math.abs(a - b) >= 60_000) ? raw : undefined;
  }
  return raw.replace(/\s+/g, "") !== v.replace(/\s+/g, "") ? raw : undefined;
}

function clone<T>(v: T): T {
  return structuredClone(v);
}

export function applyReview(inputs: ReviewInputs, state: ReviewState): ReviewView {
  const messages = inputs.opts.messages ?? [];
  // the payment rows, rules first (H-1); each one's payee is set once the user's edits are in (assignPayees, below)
  const receiptAmounts = inputs.receipts.map((r) => r.fields.amount?.value).filter((v): v is string => !!v);
  const x = clone(composePayments(inputs.x, messages, inputs.map, inputs.input, receiptAmounts));
  if (inputs.opts.country === "id") indonesianOnly(x, inputs.input);
  // "How much did you send here?": the amount the user chose is the row's (S2b)
  const amounts = state.amounts ?? {};
  for (const p of x.payments as Pay[]) {
    const v = p.amountAsk ? amounts[paymentKey(p)] : undefined;
    if (v) Object.assign(p, { amount: v, amountAnswered: true });
  }
  const map: TokenMap = new Map([...inputs.map].map(([k, v]) => [k, { ...v }]));
  const receipts = clone(inputs.receipts);

  for (const o of state.overrides) {
    if (o.t === "payment" && x.payments[o.idx]) x.payments[o.idx][o.key] = o.value;
    else if (o.t === "scamType" && (SCAM_TYPES as readonly string[]).includes(o.value)) x.scamType = o.value;
    else if (o.t === "token" && map.has(o.token)) map.set(o.token, { ...map.get(o.token)!, value: o.value });
    else if (o.t === "receipt") {
      const r = receipts.find((y) => y.fileId === o.fileId);
      // an account typed over a "From" value that held digits (no separate payer account on that receipt)
      const key = o.key === "payerAccount" && r && !r.fields.payerAccount && r.fields.payer ? "payer" : o.key;
      const f = r?.fields[key];
      if (r && f) r.fields[key] = { value: o.value, ...(f.bbox ? { bbox: f.bbox } : {}), conf: 100 };
    }
  }
  // who each payment went to, paired on the values as edited (receipt amount, time and reference, payment overrides,
  // amount answers): the same pairing buildFieldsForReceipts makes below, so "Paid to" and the fields never disagree
  // (U5 item 1)
  Object.assign(x, assignPayees(x, receipts, map, inputs.opts));
  // a scam type the user chose themselves is no longer the AI's word alone
  if (state.overrides.some((o) => o.t === "scamType")) delete x.scamTypeReview;
  // a token that is a payment's reference (a long receipt reference number is tokenized as ACC) is not a suspect
  // account; only a verified reference counts (S2b item 5): a receipt's own, or one a rules row's own message states
  // (a row only the AI reported never takes a suspect away, nor does a payment the user said is not theirs)
  const receiptRefs = receipts.map((r) => digitsOf(r.fields.ref?.value ?? "")).filter((d) => d.length >= 6);
  const refs = new Set(
    (x.payments as Pay[]).filter((p) => p.origin === "rules" && p.refToken && !state.removed.includes(paymentKey(p))).map((p) => p.refToken!),
  );
  for (const [tok, e] of map) if (REF_KINDS.has(e.kind) && receiptRefs.includes(digitsOf(e.value))) refs.add(tok);
  x.suspects = x.suspects.filter((s) => !state.removed.includes(s.token) && !(refs.has(s.token) && s.kind === "ACC" && !x.payments.some((p) => p.toToken === s.token)));

  const removedNames = state.removed.flatMap((k) => [inputs.map.get(k), map.get(k)]).filter((v) => v?.kind === "NAME").map((v) => v!.value);
  // an AI-only copy of a receipt's payment goes, on the values as edited (U9); indexes stay, like a removed payment's
  const copies = receiptCopies(x.payments as Pay[], receipts, map, messages);
  const built = buildFieldsForReceipts(x, receipts, map, inputs.opts, removedNames).filter(
    (f) => !(f.key.startsWith("payment.") && f.payIdx !== undefined && copies.has(f.payIdx)),
  );

  const tokens = new Map<string, string>();
  const needsReview = new Set<string>();
  let j = 0;
  for (const f of built) {
    if (SUSPECT_LOOP.has(f.key)) {
      const s = x.suspects[j++];
      if (s) {
        // a suspect the AI found on the receipt (sent with the request: the first receipt) points at it
        const rk = s.sourceIds.find((i) => i.startsWith("receipt."))?.slice(8) as ReceiptKey | undefined;
        const r0 = receipts[0];
        if (f.source.kind === "user" && rk && r0?.fields[rk]) {
          const bbox = r0.fields[rk]!.bbox;
          f.source = { kind: "receipt", fileId: r0.fileId, ...(bbox ? { bbox } : {}) };
        }
        tokens.set(f.id, s.token);
        // a case-like number the money was sent to is an account: not asked about as a case number
        const paidTo = x.payments.some((p) => p.toToken === s.token);
        const caseLike = s.kind === "CASE" || !!map.get(s.token)?.caseLike || labelledNotAccount(s, map, messages);
        // a name printed on one of the user's receipts as its payee is that receipt's, not the AI's word alone (U6 item 8)
        const onReceipt = s.kind === "NAME" && receipts.some((r) => !!r.fields.payeeName?.value && normName(r.fields.payeeName.value) === normName(f.value));
        // the hint only ever adds a question (a possible case number nobody paid), never takes one away
        const ask = (caseLike && !paidTo) || (!!s.needsReview && !onReceipt);
        if (ask && !state.kept.includes(s.token)) needsReview.add(f.id);
      }
    } else if (f.key === "payment.ref" && f.source.kind !== "receipt" && f.payIdx !== undefined) {
      const t = x.payments[f.payIdx]?.refToken;
      if (t) tokens.set(f.id, t);
    }
  }
  // a payment the AI left out (gate 2, H-1) with no receipt showing it waits for the user's keep / remove, by its amount
  // row; "Not my payment" takes all its rows out
  // a payment whose amount the chat does not state waits for "How much did you send here?" (S2b) the same way; its
  // "Not my payment" takes it out too
  const payKeys = new Map<string, string>();
  const asks = new Map<string, string>();
  const removedPays = new Set<number>();
  const undecidedPays = new Set<number>();
  for (const f of built) {
    if (f.key !== "payment.amount" || f.payIdx === undefined || (f.source.kind === "receipt" && !f.choices)) continue;
    const p = x.payments[f.payIdx] as Pay | undefined;
    const ask = !!p?.amountAsk && !!f.choices;
    if (!p || (!p.needsReview && !ask)) continue;
    const key = paymentKey(p);
    (ask ? asks : payKeys).set(f.id, key);
    // a row a receipt backs is never "Not my payment": the receipt is the victim's own proof of a transfer
    if (state.removed.includes(key) && f.source.kind !== "receipt") removedPays.add(f.payIdx);
    else if (ask ? !p.amountAnswered : !state.kept.includes(key)) {
      undecidedPays.add(f.payIdx);
      needsReview.add(f.id);
    }
  }
  const payOf = (f: ReviewField) => (f.key.startsWith("payment.") && f.payIdx !== undefined ? f.payIdx : -1);
  // suspects with no token (a receipt's holder name) are removed by their stable key
  const kept = built.filter(
    (f) => !(f.key.startsWith("suspect.") && !tokens.has(f.id) && state.removed.includes(stableKey(f, { tokens }))) && !removedPays.has(payOf(f)),
  );
  // a mismatch always waits for the user's choice of side (a time is otherwise not asked about)
  const needsConfirm = new Set(kept.filter((f) => (!f.confirmed || !!f.sides) && f.key !== "victim.bank").map((f) => f.id));
  const view: ReviewView = { fields: kept, tokens, needsConfirm, needsReview, edited: new Set(), payKeys, asks, over: !!x.rulePaymentsOver };

  const fields = kept.map((f) => {
    const o = state.overrides.find((y) => y.t === "field" && y.id === f.id) as Extract<Override, { t: "field" }> | undefined;
    const target = overrideFor(f, "", view);
    const edited = !!o || (!!target && state.overrides.some((y) => sameTarget(y, target)));
    if (edited) view.edited.add(f.id);
    // the story or chronology as the user wrote it: a personal ID in it shows its last 4 digits only, as the AI's does
    if (o) return { ...f, value: AI_TEXT.has(f.key) ? maskIds(o.value, privateIds(map)) : o.value, source: { kind: "user" as const }, status: "ok" as const, reason: undefined, notes: undefined, sides: undefined, confirmed: true };
    if (f.sides) {
      // a mismatch is settled by the user's choice of side; a mismatch confirmed before choices existed kept its own side
      const key = stableKey(f, view);
      const own = f.source.kind === "receipt" ? "receipt" : "chat";
      const chose = state.choices[key] ?? (state.confirmed.includes(key) ? own : undefined);
      if (chose) {
        const value = f.sides[chose].value;
        // the receipts as the user corrected them (the same copy the receipt side's value comes from)
        const said = receiptSaid(f, value, receipts, inputs.opts);
        return { ...f, value, chose, confirmed: true, ...(said ? { receiptSays: said } : {}) };
      }
      return { ...f, confirmed: false };
    }
    if (needsConfirm.has(f.id)) return { ...f, confirmed: state.confirmed.includes(stableKey(f, view)) };
    return f;
  });
  view.fields = fields.map((f) => {
    const { reason, notes, sides, undecided: _u, ...rest } = f;
    void _u;
    // waiting for keep / remove: never in a letter (renderPlaybook leaves it out); an unsure suspect is not confirmed yet
    const open = undecidedPays.has(payOf(f)) || (SUSPECT_LOOP.has(f.key) && needsReview.has(f.id));
    const wait = open ? { undecided: true as const, ...(SUSPECT_LOOP.has(f.key) ? { confirmed: false } : {}) } : {};
    return { ...rest, ...wait, ...(reason ? { reason } : {}), ...(notes?.length ? { notes } : {}), ...(sides ? { sides } : {}) };
  });
  return view;
}

/** What "Not the scammer's — remove" stores: the suspect's token, or its stable key when it has none. */
export function removalKey(f: ReviewField, view: Pick<ReviewView, "tokens">): string {
  return view.tokens.get(f.id) ?? stableKey(f, view);
}

const NOT_ACCOUNT = /\b(?:FIR|complaint|acknowledg(?:e)?ment|ack\.?)\b[^\n]{0,24}$/i;
/** An account token the chat itself calls an FIR / complaint / acknowledgement number: the user decides. */
function labelledNotAccount(s: ExtractionResult["suspects"][number], map: TokenMap, messages: ChatMessage[]): boolean {
  if (s.kind !== "ACC") return false;
  const raw = map.get(s.token)?.value;
  if (!raw) return false;
  return s.sourceIds.some((id) => {
    const text = messages.find((m) => m.id === id)?.text ?? "";
    const at = text.indexOf(raw);
    return at >= 0 && NOT_ACCOUNT.test(text.slice(Math.max(0, at - 40), at));
  });
}

/** A key for a field that survives rebuilds (ids shift when a suspect is removed). */
export function stableKey(f: ReviewField, view: Pick<ReviewView, "tokens">): string {
  const token = view.tokens.get(f.id);
  if (SUSPECT_LOOP.has(f.key) && token) return `${f.key}@${token}`;
  if (f.key.startsWith("payment.") && f.payIdx !== undefined) return `${f.key}#${f.payIdx}@${f.source.kind === "receipt" ? f.source.fileId : "chat"}`;
  if (f.source.kind === "receipt") return `${f.key}@${f.source.fileId}`;
  return f.id;
}

/** Which input a new value for this field changes (so the checks re-run on it). null: not editable. */
export function overrideFor(f: ReviewField, value: string, view: Pick<ReviewView, "tokens">): Override | null {
  if (f.key === "receipt.dropped") return null;
  if (f.key === "victim.bank" || AI_TEXT.has(f.key)) return { t: "field", id: f.id, value };
  if (f.key === "scam.type") return (SCAM_TYPES as readonly string[]).includes(value) || value === "" ? { t: "scamType", value: value as ScamType } : null;
  const rk = RECEIPT_KEY[f.key];
  if (f.source.kind === "receipt" && rk) return { t: "receipt", fileId: f.source.fileId, key: rk, value };
  if (f.payIdx !== undefined && f.key === "payment.amount") return { t: "payment", idx: f.payIdx, key: "amount", value };
  if (f.payIdx !== undefined && f.key === "payment.time") return { t: "payment", idx: f.payIdx, key: "at", value };
  const token = view.tokens.get(f.id);
  if (token) return { t: "token", token, value };
  return { t: "field", id: f.id, value };
}

export function sameTarget(a: Override, b: Override): boolean {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case "receipt":
      return a.fileId === (b as typeof a).fileId && a.key === (b as typeof a).key;
    case "payment":
      return a.idx === (b as typeof a).idx && a.key === (b as typeof a).key;
    case "token":
      return a.token === (b as typeof a).token;
    case "scamType":
      return true;
    case "field":
      return a.id === (b as typeof a).id;
  }
}

/**
 * The report unlocks once every number is confirmed, the story and the chronology are read (or edited), and every
 * unsure suspect is decided. `toRead`: how many of the unconfirmed are those texts.
 */
export function reportGate(view: ReviewView): { ready: boolean; left: number; unconfirmed: number; undecided: number; toRead: number } {
  const open = view.fields.filter((f) => view.needsConfirm.has(f.id) && !f.confirmed);
  const unconfirmed = open.length;
  const toRead = open.filter((f) => READ_AT_REPORT.has(f.key)).length;
  const undecided = view.needsReview.size;
  return { ready: unconfirmed + undecided === 0, left: unconfirmed + undecided, unconfirmed, undecided, toRead };
}

/** A typed amount as digits with an optional 2-digit decimal part; null when it is not an amount. */
export function normalizeAmountInput(s: string, country: CountryCode): string | null {
  const v = s.replace(/(?:rp|idr|rs\.?|inr|₹)/gi, "").replace(/\s+/g, "");
  if (!/^\d[\d.,]*$/.test(v)) return null;
  const dec = country === "id" ? /,(\d{1,2})$/ : /\.(\d{1,2})$/;
  const m = dec.exec(v);
  const int = (m ? v.slice(0, m.index) : v).replace(/[.,]/g, "");
  const out = m ? `${String(Number(int))}.${m[1]}` : String(Number(int));
  return /^\d{1,13}(?:\.\d{1,2})?$/.test(out) ? out : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** An instant as ISO 8601 with the zone's offset ("2026-11-20T21:41:00+05:30"). */
export function isoInZone(ms: number, tz: string): string {
  const off = zoneOffsetMs(ms, tz);
  const d = new Date(Math.floor(ms / 1000) * 1000 + off);
  const sign = off < 0 ? "-" : "+";
  const abs = Math.abs(off) / 60000;
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}
