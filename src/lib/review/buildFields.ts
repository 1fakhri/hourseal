// Builds the review screen's fields. Status is decided here, by code; the AI only supplies values.
// Values are detokenized and live on the device only. Only a cross-check between two sources
// (receipt vs chat) can produce "mismatch"; anything unverifiable is "needs-check".
import { checkIfsc } from "@/lib/checks/ifsc";
import { checkIdAccount, checkIdBank, findIdBank } from "@/lib/checks/idBank";
import { crossCheckAmount, crossCheckTime, type CountryCode } from "@/lib/checks/crossChecks";
import type { CheckResult, Status } from "@/lib/checks/types";
import { checkUpi } from "@/lib/checks/upi";
import { checkUtr } from "@/lib/checks/utr";
import type { ExtractionResult } from "@/lib/ai/schema";
import type { ChatMessage } from "@/lib/chat/parse";
import type { Bbox, ReceiptFields } from "@/lib/ocr/receipt";
import { detect, digitsOf } from "@/lib/privacy/detect";
import { detokenize, type TokenMap } from "@/lib/privacy/tokenize";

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
  | "scam.type"
  | "scam.narrative"
  | "receipt.dropped";

export type ReviewSource =
  | { kind: "chat"; messageId: string }
  | { kind: "receipt"; fileId: string; bbox?: Bbox }
  | { kind: "user" };

export type ReviewField = {
  key: FieldKey;
  label: string;
  value: string; // detokenized, device only
  source: ReviewSource;
  status: Status;
  reason?: string;
  confirmed: boolean;
};

export type BuildOptions = {
  tz: string;
  country: CountryCode;
  messages?: ChatMessage[]; // lets a payment with no `at` take its time from its source messages
  receiptFileId?: string;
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
  "scam.type": "Type of scam",
  "scam.narrative": "What happened",
  "receipt.dropped": "Receipt details not read by AI",
};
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
const worse = (a: CheckResult, b: CheckResult): CheckResult => (RANK[b.status] > RANK[a.status] ? b : a);
const unresolved = (v: string) => /\[[A-Z]+-\d+\]/.test(v);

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

  const add = (key: FieldKey, value: string, source: ReviewSource, check: CheckResult = { status: "ok" }) => {
    if (unresolved(value) && key !== "scam.narrative") {
      check = { status: "needs-check", reason: "This value could not be restored on your device. Enter it yourself." };
    }
    out.push({
      key,
      label: LABELS[key],
      value,
      source,
      status: check.status,
      ...(check.reason ? { reason: check.reason } : {}),
      confirmed: !NUMBER_LIKE.has(key),
    });
  };
  const recSrc = (f: RF): ReviewSource => ({ kind: "receipt", fileId, ...(f.bbox ? { bbox: f.bbox } : {}) });
  const lowOcr = (f: RF): CheckResult | null =>
    f.lookalike || (f.conf !== undefined && f.conf <= LOW_CONF)
      ? {
          status: "needs-check",
          reason: f.lookalike
            ? "The currency sign on the receipt may be misread. Check it against the original."
            : "The receipt text was hard to read. Check it against the original.",
        }
      : null;

  // Chat-side payments for the same transaction: those sharing the receipt's reference if any,
  // else all in the receipt's currency.
  const rRef = r?.ref ? digitsOf(r.ref.value) : "";
  const cur = r?.currency?.value;
  let pays = x.payments.filter((p) => !cur || !/^(INR|IDR)$/.test(cur) || p.currency === cur);
  const sameRef = pays.filter((p) => p.refToken && rRef && digitsOf(resolve(p.refToken)) === rRef);
  if (sameRef.length) pays = sameRef;
  const pay = pays[0];
  const chatSrc = (): ReviewSource => {
    const id = pay && msgId(pay.sourceIds);
    return id ? { kind: "chat", messageId: id } : { kind: "user" };
  };

  // amount
  if (r?.amount || pay) {
    const rec = r?.amount ?? null;
    const check: CheckResult = rec
      ? (lowOcr(rec) ?? crossCheckAmount(rec.value, pays.map((p) => p.amount), opts.country))
      : { status: "needs-check", reason: "Only the chat states this amount; no receipt backs it." };
    add("payment.amount", rec?.value ?? pay!.amount, rec ? recSrc(rec) : chatSrc(), check);
  }

  // time
  const recTime = r?.time ?? null;
  const chatTimes = pays.flatMap((p) =>
    p.at ? [p.at] : p.sourceIds.map((i) => byId.get(i)?.at).filter((t): t is string => !!t),
  );
  if (recTime || chatTimes.length) {
    const check: CheckResult = recTime
      ? worse(crossCheckTime(recTime.value, chatTimes, 10, opts.tz), lowOcr(recTime) ?? { status: "ok" })
      : { status: "needs-check", reason: "Only the chat gives the time; no receipt backs it." };
    add("payment.time", recTime?.value ?? chatTimes[0], recTime ? recSrc(recTime) : chatSrc(), check);
  }

  // reference
  const chatRefTok = pays.find((p) => p.refToken)?.refToken;
  const chatRef = chatRefTok ? resolve(chatRefTok) : null;
  if (r?.ref || chatRef) {
    const val = r?.ref?.value ?? chatRef!;
    let check: CheckResult = opts.country === "in" ? checkUtr(val) : { status: "ok" };
    if (r?.ref) {
      const ocr = lowOcr(r.ref);
      if (ocr) check = worse(check, ocr);
      if (chatRef && !unresolved(chatRef) && digitsOf(chatRef) !== digitsOf(r.ref.value)) {
        check = { status: "mismatch", reason: "The reference on the receipt is different from the one in the chat." };
      }
    } else if (check.status === "ok") {
      check = { status: "needs-check", reason: "Only the chat gives this reference; no receipt backs it." };
    }
    add("payment.ref", val, r?.ref ? recSrc(r.ref) : chatSrc(), check);
  }

  // suspects; the one the chat says was paid is cross-checked against what the receipt names
  const toTok = pays.find((p) => p.toToken)?.toToken;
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
        : s.kind === "ACC"
          ? "suspect.account"
          : s.kind === "PH"
            ? "suspect.phone"
            : "suspect.name";
    let check: CheckResult = { status: "ok" };
    if (s.kind === "UPI") check = checkUpi(value);
    else if (s.kind === "ACC") {
      const n = digitsOf(value).length;
      check =
        opts.country === "id" && recBank
          ? checkIdAccount(recBank, value)
          : n >= 9 && n <= 18
            ? { status: "ok" }
            : { status: "needs-check", reason: `A bank account usually has 9 to 18 digits; this has ${n}.` };
    } else if (s.kind === "PH") {
      const d = digitsOf(value);
      const okLen =
        opts.country === "in" ? /^(?:91|0)?[6-9]\d{9}$/.test(d) : /^(?:62|0)8\d{7,11}$/.test(d);
      check = okLen
        ? { status: "ok" }
        : { status: "needs-check", reason: "This phone number does not have the usual length or prefix." };
    }
    if (toTok && s.token === toTok) {
      for (const f of recvOnReceipt) {
        if (sameIdent(f.value, value) === false) {
          check = { status: "mismatch", reason: `The receipt shows the money went to ${f.value}; the chat names ${value}.` };
          break;
        }
      }
    }
    if (s.needsReview) {
      check = worse(check, { status: "needs-check", reason: "The AI was not sure about this one. Check it against the chat." });
    }
    add(key, value, source, check);
  }

  // bank
  if (r?.bank) {
    let check: CheckResult;
    if (opts.country === "id") check = checkIdBank(r.bank.value);
    else check = detect(r.bank.value).some((d) => d.kind === "IFSC") ? checkIfsc(r.bank.value) : { status: "ok" };
    if (opts.country === "id" && findIdBank(r.bank.value)) check = { status: "ok" };
    const ocr = lowOcr(r.bank);
    add("suspect.bank", r.bank.value, recSrc(r.bank), ocr ? worse(check, ocr) : check);
  }

  // the victim's own account (receipt payer)
  if (r?.payer) {
    const looksAcc = /\d{4}/.test(r.payer.value);
    const ocr = lowOcr(r.payer);
    const check: CheckResult = looksAcc
      ? { status: "ok" }
      : { status: "needs-check", reason: "This does not look like an account number." };
    add("victim.account", r.payer.value, recSrc(r.payer), ocr ? worse(check, ocr) : check);
  }

  // scam type and narrative
  const firstId = msgId(x.timeline.flatMap((t) => t.sourceIds));
  const textSrc: ReviewSource = firstId ? { kind: "chat", messageId: firstId } : { kind: "user" };
  add(
    "scam.type",
    x.scamType,
    textSrc,
    x.scamType === "other"
      ? { status: "needs-check", reason: "The AI could not pick a specific scam type. Choose the closest one." }
      : { status: "ok" },
  );
  add("scam.narrative", resolve(x.narrative), textSrc);

  if (x.droppedFields?.length) {
    const names = x.droppedFields.join(", ");
    add("receipt.dropped", names, { kind: "receipt", fileId }, {
      status: "needs-check",
      reason: `These receipt details were not sent to AI (${names}). Check them yourself.`,
    });
  }
  return out;
}
