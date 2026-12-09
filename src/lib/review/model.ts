// The review screen's model, on top of buildReviewFields (which it never changes):
//  - mergeSameRefPayments: a receipt-only payment that carries the same UTR token as a chat payment is
//    the same transaction seen twice; it is folded into the chat payment so a differing amount shows as a
//    mismatch on one payment instead of two unrelated payments.
//  - buildFieldsForReceipts: buildReviewFields takes one receipt; with several (Indonesia: one per transfer)
//    it runs once per receipt and keeps, for each payment and each suspect, the run whose receipt belongs to it.
//    Each receipt's payee name becomes that account's holder name, and an account paid from a receipt points
//    at that receipt, so the playbook pairs bank, account and holder by source (one IASC form per pair).
//  - assignPayees: a payment with no destination takes its receipt's payee, so the report names one payee.
//  - anchorReceipts: a receipt whose UTR the chat states next to an amount gets that chat message as its chat
//    side even when the AI reported no payment for it, so the cross-check never depends on the model's output.
//  - applyReview: the user's edits (as overrides of the inputs, so every deterministic check re-runs),
//    removed suspects, kept suspects and confirmations (by keys that survive a rebuild) -> the fields.
// Pure: nothing here touches storage or the network.
import { closeToReceipt, SCAM_TYPES, type ExtractionResult, type ScamType } from "@/lib/ai/schema";
import { zoneOffsetMs, type CountryCode } from "@/lib/checks/crossChecks";
import { parseAmounts, type ReceiptFields } from "@/lib/ocr/receipt";
import type { ChatMessage } from "@/lib/chat/parse";
import { digitsOf } from "@/lib/privacy/detect";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { AI_TEXT, buildReviewFields, type BuildOptions, type FieldKey, type ReviewField } from "./buildFields";

export type ReceiptInput = { fileId: string; fields: ReceiptFields };
export type ReviewInputs = {
  x: ExtractionResult;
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
};
export const emptyReviewState = (): ReviewState => ({ overrides: [], confirmed: [], removed: [], kept: [], choices: {} });

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** A stored review state of any age (or none, or damaged) as the current shape: missing parts default to empty. */
export function normalizeReviewState(raw: unknown): ReviewState {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const choices: ReviewState["choices"] = {};
  if (o.choices && typeof o.choices === "object" && !Array.isArray(o.choices))
    for (const [k, v] of Object.entries(o.choices as Record<string, unknown>)) if (v === "receipt" || v === "chat") choices[k] = v;
  return {
    overrides: Array.isArray(o.overrides) ? (o.overrides as Override[]).filter((x) => !!x && typeof x === "object" && "t" in x) : [],
    confirmed: strings(o.confirmed),
    removed: strings(o.removed),
    kept: strings(o.kept),
    choices,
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
};

/** Texts the user reads (confirms) at the report, not in the Check beats: the AI's story and chronology, and a scam type
 *  the AI and the rules disagree on. */
export const READ_AT_REPORT = new Set<FieldKey>([...AI_TEXT, "scam.type"]);

/** Where "Yes, it's mine" / "Not my payment" for a payment the AI left out is stored (kept / removed): its chat messages,
 *  which survive rebuilds and edits of its amount or time. */
export function paymentKey(p: ExtractionResult["payments"][number]): string {
  const ids = p.sourceIds.filter(isMsg);
  return `payment@${ids.length ? ids.join(",") : `${p.amount}${p.currency}`}`;
}

const SUSPECT_LOOP = new Set<FieldKey>(["suspect.upi", "suspect.account", "suspect.phone", "suspect.name"]);
const isMsg = (id: string) => /^m\d+$/.test(id);
const onlyReceipt = (ids: string[]) => ids.length > 0 && ids.every((i) => i.startsWith("receipt."));

/**
 * Folds a receipt-only payment into the chat payment of the same transaction. Only through a receipt's OWN reference
 * (security review gate 2, H-1): the shared refToken must be a reference read from a receipt, and a message the twin
 * cites must state it. A refToken the model chose is never enough (ensureRulePayments is the backstop either way).
 */
export function mergeSameRefPayments(x: ExtractionResult, receipts: ReceiptInput[], messages: ChatMessage[], map: TokenMap): ExtractionResult {
  const payments = x.payments.map((p) => ({ ...p, sourceIds: [...p.sourceIds] }));
  const refs = new Set(receipts.map((r) => (r.fields.ref?.value ? digitsOf(r.fields.ref.value) : "")).filter((d) => d.length >= 6));
  const byId = new Map(messages.map((m) => [m.id, m]));
  const states = (q: (typeof payments)[number], d: string) => q.sourceIds.some((i) => isMsg(i) && digitsOf(byId.get(i)?.text ?? "").includes(d));
  const out: typeof payments = [];
  for (const p of payments) {
    const d = p.refToken ? digitsOf(map.get(p.refToken)?.value ?? "") : "";
    const twin =
      p.refToken && onlyReceipt(p.sourceIds) && refs.has(d)
        ? payments.find((q) => q !== p && q.refToken === p.refToken && states(q, d))
        : undefined;
    if (!twin) {
      out.push(p);
      continue;
    }
    for (const id of p.sourceIds) if (!twin.sourceIds.includes(id) && twin.sourceIds.length < 20) twin.sourceIds.push(id);
    twin.toToken ??= p.toToken;
    twin.at ??= p.at;
  }
  return { ...x, payments: out };
}


/**
 * A receipt whose reference (UTR) the chat states next to an amount, but which no payment carries: the chat
 * message is the chat side of that payment (the AI may have left it out). Adds the reference to the payment
 * that cites the message, or adds the payment, so the receipt is cross-checked against what the chat says.
 */
export function anchorReceipts(
  x: ExtractionResult,
  receipts: ReceiptInput[],
  messages: ChatMessage[],
  map: TokenMap,
  country: CountryCode,
): ExtractionResult {
  if (!messages.length || !receipts.length) return x;
  const c = country === "id" ? "ID" : "IN";
  const cur = country === "id" ? "IDR" : "INR";
  const payments = x.payments.map((p) => ({ ...p, sourceIds: [...p.sourceIds] }));
  const tokenOf = (digits: string) => [...map].find(([, v]) => (v.kind === "UTR" || v.kind === "ACC") && digitsOf(v.value) === digits)?.[0];
  for (const r of receipts) {
    const ref = r.fields.ref?.value ? digitsOf(r.fields.ref.value) : "";
    if (ref.length < 6) continue;
    const token = tokenOf(ref);
    if (!token) continue;
    const m = messages.find((y) => !y.system && digitsOf(y.text).includes(ref) && parseAmounts(y.text, c).some((a) => a.currency === cur));
    if (!m) continue;
    const carrying = payments.find((p) => p.refToken && digitsOf(map.get(p.refToken)?.value ?? "") === ref);
    if (carrying) {
      // it cites only the receipt: the chat message stating the same UTR is its chat side too
      if (!carrying.sourceIds.some(isMsg) && carrying.sourceIds.length < 20) carrying.sourceIds.push(m.id);
      continue;
    }
    const citing = payments.find((p) => p.sourceIds.includes(m.id) && !p.refToken);
    if (citing) {
      citing.refToken = token;
      continue;
    }
    const amount = parseAmounts(m.text, c).find((a) => a.currency === cur)!;
    payments.push({ amount: amount.value, currency: cur, at: m.at, refToken: token, sourceIds: [m.id] });
  }

  // a receipt no payment claims (no shared reference, no payment of its amount to its account): the chat
  // message that states both its amount and its account / UPI ID is that payment's chat side
  const cents = (v: string) => Math.round(Number(v) * 100);
  const destOf = (r: ReceiptInput) => [r.fields.account?.value, r.fields.payee?.value].filter((v): v is string => !!v && (digitsOf(v).length >= 6 || v.includes("@")));
  const sameDest = (token: string | undefined, r: ReceiptInput) => {
    const v = token ? map.get(token)?.value : undefined;
    return !!v && destOf(r).some((d) => (digitsOf(d).length >= 6 ? digitsOf(d) === digitsOf(v) : d.toLowerCase() === v.toLowerCase()));
  };
  for (const r of receipts) {
    const amt = r.fields.amount?.value;
    if (!amt || r.fields.amount?.lookalike) continue;
    const refD = r.fields.ref?.value ? digitsOf(r.fields.ref.value) : "";
    const claimed = payments.some(
      (p) =>
        (refD.length >= 6 && p.refToken && digitsOf(map.get(p.refToken)?.value ?? "") === refD) ||
        (cents(p.amount) === cents(amt) && (sameDest(p.toToken, r) || !p.toToken)),
    );
    if (claimed) continue;
    const dests = destOf(r);
    if (!dests.length) continue;
    const m = messages.find(
      (y) =>
        !y.system &&
        parseAmounts(y.text, c).some((a) => a.currency === cur && cents(a.value) === cents(amt)) &&
        dests.some((d) => (digitsOf(d).length >= 6 ? digitsOf(y.text).includes(digitsOf(d)) : y.text.toLowerCase().includes(d.toLowerCase()))),
    );
    if (!m) continue;
    const dest = dests
      .map((d) => [...map].find(([, e]) => KINDS_TO.has(e.kind) && (digitsOf(d).length >= 6 ? digitsOf(e.value) === digitsOf(d) : e.value.toLowerCase() === d.toLowerCase()))?.[0])
      .find((t): t is string => !!t);
    payments.push({ amount: amt, currency: cur, at: r.fields.time?.value ?? m.at, ...(dest ? { toToken: dest } : {}), sourceIds: [m.id] });
  }
  return { ...x, payments };
}

type Payment = ExtractionResult["payments"][number];
const citesReceipt = (p: Payment) => p.sourceIds.some((i) => i.startsWith("receipt."));

/**
 * The H-1 backstop (security review gate 2), run last on the payment list the review builds its fields from, after
 * every merge and fold: each payment the deterministic rules read from the victim's own messages maps one to one to a
 * distinct row. A row is a rules payment's only when it cites that payment's message, or when it is the one row read
 * from the receipt the AI saw and the rules payment is within 0.1% of that receipt's own amount (it then takes the
 * message, so the chat's figure is cross-checked). Two rules payments never share a row; one left without a row comes
 * back as a "left out" row (needsReview) for the victim to keep or remove. A model's refs, times and amounts never make
 * a match, and a matched row carries the chat's own amount (the rules' reading), not the model's.
 */
export function ensureRulePayments(x: ExtractionResult, rules: Payment[], receipt?: ReceiptFields): ExtractionResult {
  if (!rules.length) return x;
  const payments = x.payments.map((p) => ({ ...p, sourceIds: [...p.sourceIds] }));
  const msgsOf = (p: Payment) => p.sourceIds.filter(isMsg);
  const adj = rules.map((r) => {
    const ids = msgsOf(r);
    return payments.flatMap((p, k) => (p.sourceIds.some((i) => ids.includes(i)) ? [k] : []));
  });
  // a maximum one-to-one matching (augmenting paths; at most 20 by 20)
  const rowOf = rules.map(() => -1);
  const ruleOf = new Map<number, number>();
  const assign = (j: number, seen: Set<number>): boolean => {
    for (const k of adj[j]) {
      if (seen.has(k)) continue;
      seen.add(k);
      const o = ruleOf.get(k);
      if (o === undefined || assign(o, seen)) {
        ruleOf.set(k, j);
        rowOf[j] = k;
        return true;
      }
    }
    return false;
  };
  rules.forEach((_, j) => assign(j, new Set()));
  // the single receipt pairing, by the receipt's own amount
  const rAmt = receipt?.amount?.value;
  if (rAmt) {
    const j = rules.findIndex((r, i) => rowOf[i] < 0 && closeToReceipt(r.amount, rAmt));
    const k = payments.findIndex((p, i) => !ruleOf.has(i) && citesReceipt(p) && closeToReceipt(p.amount, rAmt));
    if (j >= 0 && k >= 0) {
      rowOf[j] = k;
      ruleOf.set(k, j);
      for (const id of msgsOf(rules[j])) if (!payments[k].sourceIds.includes(id)) payments[k].sourceIds.push(id);
    }
  }
  // a matched row's own figure is the chat's (the rules' reading of the victim's message), never the model's: the
  // row the receipt pairs with shows the receipt's figure anyway and is cross-checked against this one (a mismatch)
  for (const [k, j] of ruleOf) {
    payments[k].amount = rules[j].amount;
    payments[k].currency = rules[j].currency;
  }
  const missing = rules.flatMap((r, j) => (rowOf[j] < 0 ? [{ ...r, sourceIds: [...r.sourceIds], needsReview: true as const }] : []));
  return { ...x, payments: [...payments, ...missing] };
}

/** The rules' chat payments a result is checked against: sent with a model's result; a rules result is its own. */
export const rulePaymentsOf = (x: ExtractionResult): Payment[] =>
  x.rulePayments ?? (x.provider === "rules" ? x.payments.filter((p) => p.sourceIds.some(isMsg)) : []);

const KINDS_TO = new Set(["UPI", "ACC", "PH"]);
/**
 * A payment with no destination (toToken) that a receipt belongs to (same reference, or the only payment and the
 * only receipt) takes the receipt's payee: its UPI ID, account or phone token. Added as a suspect when missing.
 */
export function assignPayees(x: ExtractionResult, receipts: ReceiptInput[], map: TokenMap): ExtractionResult {
  if (!receipts.length) return x;
  const payments = x.payments.map((p) => ({ ...p }));
  const suspects = [...x.suspects];
  const tokenFor = (value: string) => {
    const v = value.trim().toLowerCase();
    const d = digitsOf(value);
    return [...map].find(([, e]) => KINDS_TO.has(e.kind) && (e.value.trim().toLowerCase() === v || (d.length >= 6 && digitsOf(e.value) === d)))?.[0];
  };
  const ensureSuspect = (token: string, sourceIds: string[]) => {
    const kind = map.get(token)?.kind;
    if (kind && KINDS_TO.has(kind) && !suspects.some((s) => s.token === token)) suspects.push({ token, kind: kind as "UPI" | "ACC" | "PH", sourceIds });
  };
  payments.forEach((p, i) => {
    // a destination the model gave but did not list as a suspect is one (the report pairs payee and payment by it)
    if (p.toToken) return ensureSuspect(p.toToken, p.sourceIds.length ? p.sourceIds.slice(0, 20) : ["receipt.payee"]);
    const refDigits = p.refToken ? digitsOf(map.get(p.refToken)?.value ?? "") : "";
    const r =
      receipts.find((y) => refDigits.length >= 6 && y.fields.ref && digitsOf(y.fields.ref.value) === refDigits) ??
      (payments.length === 1 && receipts.length === 1 ? receipts[0] : undefined);
    if (!r) return;
    for (const k of ["payee", "account"] as const) {
      const v = r.fields[k]?.value;
      const token = v ? tokenFor(v) : undefined;
      if (!token) continue;
      payments[i] = { ...p, toToken: token };
      ensureSuspect(token, [`receipt.${k}`]);
      return;
    }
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
  if (receipts.length <= 1) {
    return attachReceipts(buildReviewFields(x, receipts[0]?.fields ?? null, map, { ...opts, ...(receipts[0] ? { receiptFileId: receipts[0].fileId } : {}) }), x, receipts, removedNames);
  }
  const runs = receipts.map((r) => buildReviewFields(x, r.fields, map, { ...opts, receiptFileId: r.fileId }));
  const n = x.payments.length;

  // which payment each receipt belongs to (first claim wins; a second claim becomes its own payment)
  const owner = new Map<number, number>();
  const extra: ReviewField[][] = [];
  runs.forEach((fs, ri) => {
    const mine = fs.filter((f) => f.key.startsWith("payment.") && fromReceipt(f, receipts[ri].fileId));
    const idx = mine[0]?.payIdx;
    if (idx === undefined) return;
    if (idx >= n) extra.push(fs.filter((f) => f.payIdx === idx));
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
    suspects.push(loop(runs[ri >= 0 ? ri : 0])[j]);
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

function clone<T>(v: T): T {
  return structuredClone(v);
}

export function applyReview(inputs: ReviewInputs, state: ReviewState): ReviewView {
  const messages = inputs.opts.messages ?? [];
  const merged = mergeSameRefPayments(inputs.x, inputs.receipts, messages, inputs.map);
  const anchored = anchorReceipts(merged, inputs.receipts, messages, inputs.map, inputs.opts.country);
  // last, on the list the fields are built from: no rules payment is lost (H-1 backstop)
  const x = clone(ensureRulePayments(assignPayees(anchored, inputs.receipts, inputs.map), rulePaymentsOf(inputs.x), inputs.receipts[0]?.fields));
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
  // a scam type the user chose themselves is no longer the AI's word alone
  if (state.overrides.some((o) => o.t === "scamType")) delete x.scamTypeReview;
  // a token that is a payment's reference (a long receipt reference number is tokenized as ACC) is not a
  // suspect account, whatever the model listed
  const refs = new Set(x.payments.map((p) => p.refToken).filter((t): t is string => !!t));
  x.suspects = x.suspects.filter((s) => !state.removed.includes(s.token) && !(refs.has(s.token) && s.kind === "ACC" && !x.payments.some((p) => p.toToken === s.token)));

  const removedNames = state.removed.flatMap((k) => [inputs.map.get(k), map.get(k)]).filter((v) => v?.kind === "NAME").map((v) => v!.value);
  const built = buildFieldsForReceipts(x, receipts, map, inputs.opts, removedNames);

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
        const caseLike = !!map.get(s.token)?.caseLike || labelledNotAccount(s, map, messages);
        // the hint only ever adds a question (a possible case number nobody paid), never takes one away
        const ask = (caseLike && !paidTo) || !!s.needsReview;
        if (ask && !state.kept.includes(s.token)) needsReview.add(f.id);
      }
    } else if (f.key === "payment.ref" && f.source.kind !== "receipt" && f.payIdx !== undefined) {
      const t = x.payments[f.payIdx]?.refToken;
      if (t) tokens.set(f.id, t);
    }
  }
  // a payment the AI left out (gate 2, H-1) with no receipt showing it waits for the user's keep / remove, by its amount
  // row; "Not my payment" takes all its rows out
  const payKeys = new Map<string, string>();
  const removedPays = new Set<number>();
  const undecidedPays = new Set<number>();
  for (const f of built) {
    if (f.key !== "payment.amount" || f.payIdx === undefined || f.source.kind === "receipt") continue;
    const p = x.payments[f.payIdx];
    if (!p?.needsReview) continue;
    const key = paymentKey(p);
    payKeys.set(f.id, key);
    if (state.removed.includes(key)) removedPays.add(f.payIdx);
    else if (!state.kept.includes(key)) {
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
  const view: ReviewView = { fields: kept, tokens, needsConfirm, needsReview, edited: new Set(), payKeys };

  const fields = kept.map((f) => {
    const o = state.overrides.find((y) => y.t === "field" && y.id === f.id) as Extract<Override, { t: "field" }> | undefined;
    const target = overrideFor(f, "", view);
    const edited = !!o || (!!target && state.overrides.some((y) => sameTarget(y, target)));
    if (edited) view.edited.add(f.id);
    if (o) return { ...f, value: o.value, source: { kind: "user" as const }, status: "ok" as const, reason: undefined, notes: undefined, sides: undefined, confirmed: true };
    if (f.sides) {
      // a mismatch is settled by the user's choice of side; a mismatch confirmed before choices existed kept its own side
      const key = stableKey(f, view);
      const own = f.source.kind === "receipt" ? "receipt" : "chat";
      const chose = state.choices[key] ?? (state.confirmed.includes(key) ? own : undefined);
      if (chose) return { ...f, value: f.sides[chose].value, chose, confirmed: true };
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
