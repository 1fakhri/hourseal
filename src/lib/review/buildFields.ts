// Builds the review screen's fields. Status is decided here, by code; the AI only supplies values.
// Values are detokenized and live on the device only. Only a cross-check between two sources
// (receipt vs chat) can produce "mismatch"; anything unverifiable is "needs-check".
// The AI's free text (the story and the chronology) is filtered on exactly what is displayed (sanitize.ts), starts
// unconfirmed and goes into the report only once the user has read (confirmed) or edited it (security review H1).
import { checkIfsc } from "@/lib/checks/ifsc";
import { checkIdAccount, checkIdBank } from "@/lib/checks/idBank";
import { crossCheckAmount, crossCheckTime, type CountryCode } from "@/lib/checks/crossChecks";
import type { CheckResult, Status } from "@/lib/checks/types";
import { checkPhone } from "@/lib/checks/phone";
import { checkUpi } from "@/lib/checks/upi";
import { checkUtr } from "@/lib/checks/utr";
import { REMOVED_NOTE, sanitizeDisplayed } from "@/lib/ai/sanitize";
import { closeToReceipt, TOKEN_SRC, type ExtractionResult, type ReceiptKey, type ScamType } from "@/lib/ai/schema";
import type { ChatMessage } from "@/lib/chat/parse";
import { KNOWN_BANKS, parseAmounts, type Bbox, type ReceiptFields } from "@/lib/ocr/receipt";
import { detect, digitsOf } from "@/lib/privacy/detect";
import { detokenize, type TokenMap } from "@/lib/privacy/tokenize";
import { chronologyText } from "@/lib/playbooks/render";
import { maskIds, privateIds } from "./maskIds";
import { t } from "@/i18n";

// The brief's union plus the keys the playbooks need: suspect.name and receipt.dropped.
export type FieldKey =
  | "payment.amount"
  | "payment.time"
  | "payment.ref"
  | "suspect.upi"
  | "suspect.account"
  | "suspect.bank"
  | "suspect.phone"
  | "suspect.name"
  | "victim.account"
  | "victim.bank"
  | "scam.type"
  | "scam.narrative"
  | "scam.timeline"
  | "receipt.dropped";

export type ReviewSource =
  | { kind: "chat"; messageId: string }
  | { kind: "receipt"; fileId: string; bbox?: Bbox }
  | { kind: "user" };

export type ReviewField = {
  id: string; // unique per field: the key for singletons, "<key>:<n>" for repeats. Use for edits, confirm, persistence.
  key: FieldKey; // for playbook mapping
  label: string;
  value: string; // detokenized, plain English where it is a label, device only
  code?: string; // machine value behind a plain-English value (scam type)
  payIdx?: number; // payment.* fields: index of the chat payment they belong to
  payIdxs?: number[]; // suspect fields: indexes of the chat payments whose recipient token is this suspect
  source: ReviewSource;
  status: Status;
  reason?: string;
  notes?: string[]; // extra cautions that do not change the status (e.g. OCR doubts next to a mismatch)
  confirmed: boolean;
  /** a mismatch: what each source says (as built, never swapped), so the user can pick one */
  sides?: { receipt: Side; chat: Side };
  /** the side the user chose for a mismatch; `value` is that side's value */
  chose?: "receipt" | "chat";
  /** a mismatch settled on a value the receipt does not show (the chat's, or one the user typed): the receipt's own
   *  value as read from it (applyReview). The Check screen and the report show it, and the letter says it (M15) */
  receiptSays?: string;
  /** still waiting for the user's keep / remove (a payment the AI left out, a suspect someone was unsure of): never in
   *  a letter or a form until decided (applyReview sets it, renderPlaybook leaves it out) */
  undecided?: true;
  /** a payment amount the chat does not state: the amounts the user can choose from ("How much did you send here?") */
  choices?: string[];
  /** where each of `choices` comes from, in the same order (U4 item 6) */
  choiceFrom?: ChoiceFrom[];
  /** the story is the user's own words, not the AI's (the rules fallback, or an AI story an Indonesian form cannot
   *  use: U4 item 4): "I've read it" never stands in for writing it */
  ownWords?: true;
};
export type Side = { value: string; source: ReviewSource };
/** Where an amount the user may choose was read: the receipt, a chat message that names it, the AI alone, or (no AI
 *  ran, or nothing was recorded) nowhere we can point to. */
export type ChoiceFrom = { kind: "receipt" } | { kind: "chat"; messageId: string } | { kind: "ai" } | { kind: "none" };

export type BuildOptions = {
  tz: string;
  country: CountryCode;
  messages?: ChatMessage[]; // lets a payment with no `at` take its time from its source messages
  receiptFileId?: string;
  /** the payment this receipt belongs to (pairReceipt, one to one across receipts); computed here when unset */
  receiptPay?: number;
};

type RF = NonNullable<ReceiptFields[keyof ReceiptFields]>;

const LOW_CONF = 30;
const LABELS: Record<FieldKey, string> = {
  "payment.amount": "Amount you paid",
  "payment.time": "When you paid",
  "payment.ref": "Transaction reference (UTR)",
  "suspect.upi": "Scammer's UPI ID",
  "suspect.account": "Scammer's bank account",
  "suspect.bank": "Scammer's bank",
  "suspect.phone": "Scammer's phone number",
  "suspect.name": "Name the scammer used",
  "victim.account": "Your bank account",
  "victim.bank": "Your bank",
  "scam.type": "Type of scam",
  "scam.narrative": "What happened",
  "scam.timeline": "Chronology for your report",
  "receipt.dropped": "Receipt details not read by AI",
};
/** AI-written text that goes into the letters: read (confirmed) or edited by the user first. */
export const AI_TEXT = new Set<FieldKey>(["scam.narrative", "scam.timeline"]);
/** A suspect that looks like a police case or FIR number: listed, but the user decides. */
/** The OCR read the currency sign as a lookalike glyph (¥ for ₹): the screens say it in their own words. */
export const LOOKALIKE_REASON = "We weren't sure we read the ₹ sign correctly. Check the screenshot.";
export const CASE_LIKE_REASON = "This may be a case number, not a bank account. Is it the scammer's?";
/** A victim-reported payment the AI left out (the rules found it, extract.ts): the user keeps or removes it. */
export const LEFT_OUT_REASON = t.review.numbers.leftOut;
/** A payment only the AI reported (no victim message the rules read states it): the user keeps or removes it. */
export const AI_ONLY_REASON = t.review.numbers.aiOnly;
/** The victim's message states no amount (the rules took one from another message): the user says how much (S2b). */
export const HOW_MUCH_REASON = t.review.numbers.howMuch;
/** the same question when a receipt pairs with the row: its amount is offered first (re-check X1) */
export const HOW_MUCH_RECEIPT_REASON = t.review.numbers.howMuchReceipt;
/** A second amount the victim's own message names: the user says whether it is a payment of its own (S2b). */
export const ALSO_NAMED_REASON = t.review.numbers.alsoNamed;
/** The AI's scam type differs from the rules' guess: read (confirmed) or changed at the report, like the story. */
export const SCAM_TYPE_REASON = t.report.story.typeCheck;
/** A suspect only the model listed (security review gate 2, H-1): the user checks it against the chat. */
export const AI_UNSURE_REASON = "The AI was not sure about this one. Check it against the chat.";
export const READ_REASON = "Read this before it goes in your report. Change anything that isn't right.";

/**
 * The model's timeline as displayed: tokens restored, and each summary filtered like the story (a rules timeline
 * quotes the chat, so only links and contact details are removed from it). `removed`: something was taken out.
 */
// what an export writes for a file, a deleted or a missing message: never chronology text (UI gate 2, B3)
const ARTEFACT =
  /<attached:[^>]*>|<?\bMedia (?:omitted|tidak disertakan)\b>?|(?:\[removed\]|\S+)\s\(file attached\)|\bThis message was deleted\b|\bPesan ini (?:telah )?dihapus\b|\bYou deleted this message\b|\bAnda menghapus pesan ini\b|^null$/gi;

/**
 * The chronology as the user reads it, from the parsed messages: export artefacts (a media line, "<file> (file
 * attached)", a deleted message) are dropped, a line left empty by that goes, and a one-time code is never written out:
 * the event says a code was sent, `otp` (UI gate 2, B3).
 */
export function displayTimeline(x: Pick<ExtractionResult, "timeline" | "provider">, map: TokenMap) {
  let removed = false;
  const events = x.timeline.flatMap((e) => {
    // a quoted chat line (set by the rules only: a model's output cannot carry `quoted`) is filtered as a quote
    const mode = x.provider === "rules" || e.quoted ? "quote" : "ai";
    const otp = /\[OTP-\d+\]/.test(e.summary);
    const r = sanitizeDisplayed(e.summary.replace(/\[OTP-\d+\]/g, " "), map, mode);
    const text = r.text.replace(ARTEFACT, " ").replace(/\s+/g, " ").trim();
    // before a line left empty goes: what was taken out of it is still noted (U3)
    removed ||= r.removed;
    if (!text && !otp) return [];
    // the quoted line's sender, restored to the name on the phone (eventText allowlists it with the body)
    const by = e.by ? sanitizeDisplayed(e.by, map, mode).text : undefined;
    return [{ ...e, summary: text, ...(by ? { by } : {}), ...(otp ? { otp: true as const } : {}) }];
  });
  return { events, removed };
}
const NUMBER_LIKE = new Set<FieldKey>([
  "payment.amount",
  "payment.ref",
  "suspect.upi",
  "suspect.account",
  "suspect.phone",
  "victim.account",
]);

const msgId = (ids: string[]) => ids.find((i) => /^m\d+$/.test(i));
const RANK = { ok: 0, "needs-check": 1, mismatch: 2 } as const;
const uniq = (xs: string[]) => [...new Set(xs)];

/** Higher severity wins (mismatch > needs-check > ok); the loser's reason becomes a note, notes from both sides are kept. */
const worse = (a: CheckResult, b: CheckResult): CheckResult => {
  const [win, lose] = RANK[b.status] > RANK[a.status] ? [b, a] : [a, b];
  const notes = uniq([
    ...(a.notes ?? []),
    ...(b.notes ?? []),
    ...(lose.status !== "ok" && lose.reason && lose.reason !== win.reason ? [lose.reason] : []),
  ]);
  return { status: win.status, ...(win.reason ? { reason: win.reason } : {}), ...(notes.length ? { notes } : {}), ...(win.other ? { other: win.other } : {}) };
};

const SCAM_LABELS: Record<ScamType, string> = {
  digital_arrest: "Digital arrest",
  fake_bank_cs: "Fake bank customer service",
  fake_courier: "Fake courier",
  investment: "Investment scam",
  job_task: "Job/task scam",
  loan_app: "Loan app",
  family_impersonation: "Family member impersonation",
  marketplace: "Marketplace scam",
  other: "Other",
};
const RECEIPT_LABELS: Record<ReceiptKey, string> = {
  amount: "Amount",
  currency: "Currency",
  time: "Time",
  ref: "Reference number",
  payee: "Payee",
  payer: "Payer",
  bank: "Bank",
  account: "Account number",
  payeeName: "Payee name",
  payerName: "Payer name",
  payerBank: "Payer bank",
  payerAccount: "Payer account",
};
const TOKEN_ANY = new RegExp(TOKEN_SRC);
const unresolved = (v: string) => TOKEN_ANY.test(v);
const cents = (s: string) => Math.round(Number(s) * 100);
/**
 * A payment row. `origin` (set by the review model, composePayments): "rules" is a payment the deterministic rules
 * read from the victim's own message, the row's only source of amount, time and messages; "ai" is one only the AI
 * reported. Unset: a result from before rules-first rows (its own payments).
 */
export type Pay = ExtractionResult["payments"][number] & {
  origin?: "rules" | "ai";
  /** a rules row whose amount was borrowed: what the user may choose from (composePayments) */
  amountAsk?: string[];
  /** the user chose its amount (applyReview) */
  amountAnswered?: true;
  /** the second (third …) row only the AI reported with the same messages and amount */
  aiSeq?: number;
  /** a receipt backs this payment and names another payee: the destination the chat suggested (assignPayees). It is
   *  asked about against the receipt, never the payment's payee (U4 item 1) */
  chatTo?: string;
};

/**
 * Which payment a receipt belongs to, decided by the receipt's own values only (security review gate 2, H-1): a chat
 * payment (never one only the AI reported) whose message states the receipt's reference; else the one whose amount is
 * within 0.1% of the receipt's (the nearest); else, when it is the only one in that currency, the one within 10
 * minutes of the receipt's time. A model's refToken or time never decides it. -1: the receipt stands on its own.
 * A borrowed amount is the scammer's figure, so it can be set to the receipt's exactly (re-check X1): a payment whose
 * own message states its amount comes first, and a borrowed one pairs by amount only when the receipt's time is also
 * within 10 minutes of the victim's message.
 */
export function pairReceipt(
  payments: Pay[],
  r: ReceiptFields | null,
  opts: Pick<BuildOptions, "tz" | "messages">,
  taken: ReadonlySet<number> = new Set(),
): number {
  if (!r || !(r.amount || r.time || r.ref)) return -1;
  const byId = new Map((opts.messages ?? []).map((m) => [m.id, m]));
  const cur = r.currency?.value;
  const cands = payments
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => !taken.has(i) && p.origin !== "ai" && p.sourceIds.some(isMsg) && (!cur || !/^(INR|IDR)$/.test(cur) || p.currency === cur));
  // the victim's own message only: a borrowed row also carries the scammer's request (re-check X3)
  const texts = (p: Pay) => (p.amountBorrowed ? p.sourceIds.filter(isMsg).slice(-1) : p.sourceIds.filter(isMsg)).map((i) => byId.get(i)?.text ?? "");
  const inTime = (p: Pay) => {
    const times = p.at ? [p.at] : p.sourceIds.map((i) => byId.get(i)?.at).filter((t): t is string => !!t);
    return !!r.time && crossCheckTime(r.time.value, times, 10, opts.tz).status === "ok";
  };
  const ref = r.ref?.value ? digitsOf(r.ref.value) : "";
  if (ref.length >= 6) {
    const c = cands.find(({ p }) => texts(p).some((t) => digitsOf(t).includes(ref)));
    if (c) return c.i;
  }
  const amt = r.amount?.value;
  if (amt) {
    const nearest = (xs: typeof cands) => xs.reduce((a, b) => (Math.abs(Number(b.p.amount) - Number(amt)) < Math.abs(Number(a.p.amount) - Number(amt)) ? b : a)).i;
    const near = cands.filter(({ p }) => closeToReceipt(p.amount, amt));
    const stated = near.filter(({ p }) => !p.amountBorrowed);
    if (stated.length) return nearest(stated);
    const timed = near.filter(({ p }) => inTime(p));
    if (timed.length) return nearest(timed);
  }
  if (cands.length === 1 && inTime(cands[0].p)) return cands[0].i;
  return -1;
}
const isMsg = (id: string) => /^m\d+$/.test(id);
/** the same UPI ID, phone or account written two ways (case, spaces, dashes) */
const sameValue = (a: string, b: string) => {
  const da = digitsOf(a);
  return a.trim().toLowerCase() === b.trim().toLowerCase() || (/@/.test(a) ? false : da.length >= 6 && da === digitsOf(b));
};

export function buildReviewFields(
  x: ExtractionResult,
  receipt: ReceiptFields | null,
  map: TokenMap,
  opts: BuildOptions,
): ReviewField[] {
  const out: ReviewField[] = [];
  const fileId = opts.receiptFileId ?? "receipt";
  const r = receipt;
  const byId = new Map((opts.messages ?? []).map((m) => [m.id, m]));
  const resolve = (v: string) => detokenize(v, map);

  const add = (
    key: FieldKey,
    value: string,
    source: ReviewSource,
    check: CheckResult = { status: "ok" },
    extra: { code?: string; payIdx?: number; payIdxs?: number[]; sides?: ReviewField["sides"]; choices?: string[]; choiceFrom?: ChoiceFrom[] } = {},
  ) => {
    if (unresolved(value) && !AI_TEXT.has(key)) {
      check = worse(check, {
        status: "needs-check",
        reason: "This value could not be restored on your device. Enter it yourself.",
      });
    }
    const { sides, ...rest } = extra;
    out.push({
      id: key,
      key,
      label: LABELS[key],
      value,
      ...rest,
      // the two sides only while the sources disagree (a value that could not be restored is not a choice)
      ...(sides && check.status === "mismatch" ? { sides } : {}),
      source,
      status: check.status,
      ...(check.reason ? { reason: check.reason } : {}),
      ...(check.notes?.length ? { notes: check.notes } : {}),
      confirmed: !NUMBER_LIKE.has(key) && !AI_TEXT.has(key),
    });
  };
  const recSrc = (f: RF): ReviewSource => ({ kind: "receipt", fileId, ...(f.bbox ? { bbox: f.bbox } : {}) });
  const lowOcr = (f: RF): CheckResult | null =>
    f.lookalike
      ? { status: "needs-check", reason: LOOKALIKE_REASON }
      : f.conf !== undefined && f.conf <= LOW_CONF
        ? { status: "needs-check", reason: "The receipt text was hard to read. Check the screenshot." }
        : null;
  const withOcr = (check: CheckResult, f: RF) => {
    const o = lowOcr(f);
    return o ? worse(check, o) : check;
  };

  // ---- payments: one set of fields per chat payment; the receipt is matched to the one it belongs to ----
  // what the chat itself says the time was: the cited messages' own times (UI gate 2, M5: a chat side is shown with the
  // message stamped at its time, so it is never a time no cited message carries); the payment's own time when a cited
  // message has it, or when no cited message has a time at all
  const chatTimesOf = (p: Pay) => {
    const own = p.sourceIds.map((i) => byId.get(i)?.at).filter((t): t is string => !!t);
    if (!p.at) return own;
    const at = Date.parse(p.at);
    return !own.length || own.some((t) => Math.abs(Date.parse(t) - at) < 60_000) ? [p.at] : own;
  };
  const refOf = (p: Pay) => (p.refToken ? resolve(p.refToken) : null);
  // what the chat itself says was paid: the amounts in the messages the payment cites (not the AI's figure,
  // which may be copied from the receipt); the AI's amount only when the cited messages state none
  const chatAmountsOf = (p: Pay): string[] => {
    // a rules row's chat side is the rules' own reading of the victim's message: nothing else is weighed against the receipt
    if (p.origin === "rules") return [p.amount];
    const stated = p.sourceIds
      .filter((i) => /^m\d+$/.test(i))
      .flatMap((i) => parseAmounts(byId.get(i)?.text ?? "", opts.country === "id" ? "ID" : "IN"))
      .filter((a) => a.currency === p.currency)
      .map((a) => a.value);
    return stated.length ? stated : [p.amount];
  };
  const chatSrc = (p: Pay): ReviewSource => {
    const id = msgId(p.sourceIds);
    return id ? { kind: "chat", messageId: id } : { kind: "user" };
  };
  // the chat message that states the chat's side of a mismatch (else the payment's first message)
  const msgOf = (p: Pay, has: (m: ChatMessage) => boolean): ReviewSource => {
    const m = p.sourceIds.map((i) => byId.get(i)).find((y): y is ChatMessage => !!y && has(y));
    return m ? { kind: "chat", messageId: m.id } : chatSrc(p);
  };
  const amountSrc = (p: Pay, v: string) =>
    msgOf(p, (m) => parseAmounts(m.text, opts.country === "id" ? "ID" : "IN").some((a) => a.currency === p.currency && cents(a.value) === cents(v)));
  const timeSrc = (p: Pay, v: string) => msgOf(p, (m) => m.at === v);
  const hasReceiptPay = !!(r?.amount || r?.time || r?.ref);
  // where an amount the user may choose was read (U4 item 6): the receipt; else the payment's own messages, then the
  // latest message before them that names it; else only the AI reported it, when an AI ran (U5 item 4)
  const fromOf = (p: Pay, v: string, receiptAmount?: string): ChoiceFrom => {
    if (receiptAmount !== undefined && cents(v) === cents(receiptAmount)) return { kind: "receipt" };
    const cur = opts.country === "id" ? "ID" : "IN";
    const names = (m: ChatMessage | undefined) => !!m && !m.system && parseAmounts(m.text, cur).some((a) => a.currency === p.currency && cents(a.value) === cents(v));
    const own = p.sourceIds.filter(isMsg).map((i) => byId.get(i));
    const hit = own.find(names);
    if (hit) return { kind: "chat", messageId: hit.id };
    const last = own.filter((m): m is ChatMessage => !!m).at(-1);
    const all = opts.messages ?? [];
    const upTo = last ? all.indexOf(last) : all.length;
    const before = all.slice(0, Math.max(0, upTo)).reverse().find(names);
    return before ? { kind: "chat", messageId: before.id } : x.provider === "rules" ? { kind: "none" } : { kind: "ai" };
  };

  const matched = opts.receiptPay ?? pairReceipt(x.payments, r, opts);
  // the chat's references (a row only the AI reported does not count: it cannot hide the receipt's mismatch)
  const allChatRefs = (x.payments as Pay[])
    .filter((p) => p.origin !== "ai")
    .map(refOf)
    .filter((v): v is string => !!v && !unresolved(v))
    .map(digitsOf);

  const payFields = (p: Pay | null, rec: boolean, idx: number, unmatchedNote?: string) => {
    const src: ReviewSource = p ? chatSrc(p) : { kind: "user" };
    const times = p ? chatTimesOf(p) : [];
    const note = (c: CheckResult): CheckResult =>
      unmatchedNote ? worse(c, { status: "needs-check", reason: unmatchedNote, notes: [unmatchedNote] }) : c;
    // amount
    const ra = rec ? r!.amount : null;
    // an amount the victim's message does not state is always asked (S2b, re-check X1): a receipt that pairs with it
    // is offered first, and is weighed against the answer only once there is one
    const asking = !!p?.amountAsk && !p.amountAnswered;
    if (ra || p) {
      let check: CheckResult = ra
        ? note(withOcr(p && !asking ? crossCheckAmount(ra.value, chatAmountsOf(p), opts.country) : { status: "ok" }, ra))
        : { status: "needs-check", reason: "Only the chat states this amount; no receipt backs it." };
      // a payment the AI left out, with no receipt to show it: asked about first (a receipt-backed one is shown anyway)
      if (p?.needsReview && !ra)
        check = worse({ status: "needs-check", reason: p.origin === "ai" ? AI_ONLY_REASON : p.part ? ALSO_NAMED_REASON : LEFT_OUT_REASON }, check);
      const choices = p?.amountAsk ? (ra ? [ra.value, ...p.amountAsk.filter((v) => Number(v) !== Number(ra.value))] : p.amountAsk) : undefined;
      const choiceFrom = choices && p ? choices.map((v) => fromOf(p, v, ra?.value)) : undefined;
      if (asking) check = worse({ status: "needs-check", reason: ra ? HOW_MUCH_RECEIPT_REASON : HOW_MUCH_REASON }, check);
      const sides = ra && p && check.other ? { receipt: { value: ra.value, source: recSrc(ra) }, chat: { value: check.other, source: amountSrc(p, check.other) } } : undefined;
      add("payment.amount", ra?.value ?? p!.amount, ra ? recSrc(ra) : src, check, { payIdx: idx, ...(sides ? { sides } : {}), ...(choices ? { choices, choiceFrom } : {}) });
    }
    // time
    const rt = rec ? r!.time : null;
    if (rt || times.length) {
      const check: CheckResult = rt
        ? note(withOcr(p ? crossCheckTime(rt.value, times, 10, opts.tz) : { status: "ok" }, rt))
        : { status: "needs-check", reason: "Only the chat gives the time; no receipt backs it." };
      const sides = rt && p && check.other ? { receipt: { value: rt.value, source: recSrc(rt) }, chat: { value: check.other, source: timeSrc(p, check.other) } } : undefined;
      add("payment.time", rt?.value ?? times[0], rt ? recSrc(rt) : src, check, { payIdx: idx, ...(sides ? { sides } : {}) });
    }
    // reference
    const chatRef = p ? refOf(p) : null;
    const rr = rec ? r!.ref : null;
    if (rr || chatRef) {
      const val = rr?.value ?? chatRef!;
      let check: CheckResult = opts.country === "in" ? checkUtr(val) : { status: "ok" };
      if (rr) {
        check = withOcr(note(check), rr);
        // mismatch only when no chat-side reference matches the receipt's
        if (chatRef && !unresolved(chatRef) && !allChatRefs.includes(digitsOf(rr.value))) {
          check = worse(check, { status: "mismatch", reason: "The reference on the receipt is different from the one in the chat." });
        }
      } else if (check.status === "ok") {
        check = { status: "needs-check", reason: "Only the chat gives this reference; no receipt backs it." };
      }
      const sides = rr && chatRef && !unresolved(chatRef) ? { receipt: { value: rr.value, source: recSrc(rr) }, chat: { value: chatRef, source: src } } : undefined;
      add("payment.ref", val, rr ? recSrc(rr) : src, check, { payIdx: idx, ...(sides ? { sides } : {}) });
    }
  };

  x.payments.forEach((p, i) => payFields(p, i === matched, i));
  // a receipt that pairs with no chat payment is a payment row of its own, paid to the payee the receipt shows (U5)
  const ownRow = hasReceiptPay && matched < 0 ? x.payments.length : -1;
  if (ownRow >= 0) {
    payFields(null, true, x.payments.length, "This receipt does not match any payment in the chat. Check that it is the right one.");
  }

  // ---- suspects; the one the chat says was paid is cross-checked against what the receipt names ----
  // what the chat says was paid: the destination it suggested when a receipt names another (chatTo), else the payee
  const paidRow = x.payments[matched >= 0 ? matched : 0] as Pay | undefined;
  const toTok = paidRow?.chatTo ?? paidRow?.toToken;
  const recvOnReceipt = [r?.payee, r?.account].filter((f): f is RF => !!f);
  const sameIdent = (a: string, b: string): boolean | null => {
    const da = detect(a)[0];
    const db = detect(b)[0];
    if (!da || !db || da.kind !== db.kind) return null;
    return da.normalized === db.normalized;
  };
  const recBank = r?.bank?.value ?? "";
  for (const s of x.suspects) {
    const value = resolve(s.token);
    const id = msgId(s.sourceIds);
    const source: ReviewSource = id ? { kind: "chat", messageId: id } : { kind: "user" };
    const key: FieldKey =
      s.kind === "UPI"
        ? "suspect.upi"
        : s.kind === "ACC" || s.kind === "CASE"
          ? "suspect.account"
          : s.kind === "PH"
            ? "suspect.phone"
            : "suspect.name";
    let check: CheckResult = { status: "ok" };
    let sides: ReviewField["sides"];
    if (s.kind === "UPI") check = checkUpi(value);
    else if (s.kind === "ACC") {
      const n = digitsOf(value).length;
      check =
        opts.country === "id" && recBank
          ? checkIdAccount(recBank, value)
          : n >= 9 && n <= 18
            ? { status: "ok" }
            : { status: "needs-check", reason: `A bank account usually has 9 to 18 digits; this has ${n}.` };
    } else if (s.kind === "PH") check = checkPhone(value);
    if (toTok && s.token === toTok) {
      for (const f of recvOnReceipt) {
        if (sameIdent(f.value, value) === false) {
          check = worse(check, {
            status: "mismatch",
            reason: `The receipt shows the money went to ${f.value}; the chat names ${value}.`,
          });
          sides = { receipt: { value: f.value, source: recSrc(f) }, chat: { value, source } };
          break;
        }
      }
    }
    // a number written after a case keyword (a device-side hint in the token map) is asked about plainly, unless the
    // money went to it: then it is the account that was paid
    const paidTo = x.payments.some((p) => p.toToken === s.token);
    const caseLike = s.kind === "CASE" || !!map.get(s.token)?.caseLike;
    if (caseLike && !paidTo) {
      check = worse(check, { status: "needs-check", reason: CASE_LIKE_REASON });
    } else if (s.needsReview) {
      check = worse(check, { status: "needs-check", reason: AI_UNSURE_REASON });
    }
    const payIdxs = x.payments.flatMap((p, i) => (p.toToken === s.token ? [i] : []));
    if (ownRow >= 0 && recvOnReceipt.some((f) => sameValue(f.value, value))) payIdxs.push(ownRow);
    add(key, value, source, check, { ...(payIdxs.length ? { payIdxs } : {}), ...(sides ? { sides } : {}) });
  }

  // bank
  if (r?.bank) {
    const check: CheckResult =
      opts.country === "id"
        ? checkIdBank(r.bank.value)
        : detect(r.bank.value).some((d) => d.kind === "IFSC")
          ? checkIfsc(r.bank.value)
          : { status: "ok" };
    add("suspect.bank", r.bank.value, recSrc(r.bank), withOcr(check, r.bank));
  }

  // the victim's own account: the payer's account (often masked, "XXXX4821"); the "From" value only when it
  // holds digits (it is usually the victim's name)
  const payAcc = r?.payerAccount ?? (r?.payer && /\d{4}/.test(r.payer.value) ? r.payer : null);
  if (payAcc) add("victim.account", payAcc.value, recSrc(payAcc), withOcr({ status: "ok" }, payAcc));

  // the victim's bank: the payer's bank row, else a known bank named on a payer line with an account;
  // otherwise (India) an empty needs-check field for the call card ("My bank is ...")
  const payBank = r?.payerBank ?? null;
  const bankName = payBank ? payBank.value : r?.payer && /\d{4}/.test(r.payer.value) ? KNOWN_BANKS.exec(r.payer.value)?.[0] : undefined;
  if (bankName) add("victim.bank", bankName, recSrc(payBank ?? r!.payer!), payBank ? withOcr({ status: "ok" }, payBank) : { status: "ok" });
  else if (opts.country === "in") {
    // the empty needs-check field exists for the India call card ("My bank is ...")
    add("victim.bank", "", { kind: "user" }, { status: "needs-check", reason: "We could not read your bank's name from the receipt. Enter it yourself." });
    out[out.length - 1].confirmed = false;
  }

  // scam type and narrative
  const firstId = msgId(x.timeline.flatMap((t) => t.sourceIds));
  const textSrc: ReviewSource = firstId ? { kind: "chat", messageId: firstId } : { kind: "user" };
  add(
    "scam.type",
    SCAM_LABELS[x.scamType],
    textSrc,
    x.scamTypeReview
      ? { status: "needs-check", reason: SCAM_TYPE_REASON }
      : x.scamType === "other"
        ? { status: "needs-check", reason: "The AI could not pick a specific scam type. Choose the closest one." }
        : { status: "ok" },
    { code: x.scamType },
  );
  // the AI's word alone (security review gate 2, H-1): unconfirmed until the user reads or changes it at the report
  if (x.scamTypeReview) out[out.length - 1].confirmed = false;
  // a one-time code is never written out, in the story as in the chronology (UI gate 2, B3; found on the U4 Gemini frame)
  const story = sanitizeDisplayed(x.narrative.replace(/ ?\[OTP-\d+\]/g, ""), map, x.provider === "rules" ? "quote" : "ai");
  const toRead = (removed: boolean): CheckResult => ({ status: "needs-check", reason: READ_REASON, ...(removed ? { notes: [REMOVED_NOTE] } : {}) });
  // a personal ID the chat quoted (an Aadhaar, "4821 XXXX 9034") shows its last 4 digits only (mock judging round 3)
  const ids = privateIds(map);
  add("scam.narrative", maskIds(story.text, ids), textSrc, toRead(story.removed));
  if (x.provider === "rules" || !x.narrative.trim()) out[out.length - 1].ownWords = true;
  const tl = displayTimeline(x, map);
  if (tl.events.length) add("scam.timeline", maskIds(chronologyText(tl.events, opts.tz, opts.country), ids), textSrc, toRead(tl.removed));

  if (x.droppedFields?.length) {
    const names = x.droppedFields.map((k) => RECEIPT_LABELS[k]).join(", ");
    add("receipt.dropped", names, { kind: "receipt", fileId }, {
      status: "needs-check",
      reason: `${names}: not sent to AI`,
    });
  }

  // unique ids: the key for singletons, "<key>:<n>" for repeats
  const total = new Map<string, number>();
  for (const f of out) total.set(f.key, (total.get(f.key) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const f of out) {
    const n = (seen.get(f.key) ?? 0) + 1;
    seen.set(f.key, n);
    f.id = total.get(f.key)! > 1 ? `${f.key}:${n}` : f.key;
  }
  return out;
}
