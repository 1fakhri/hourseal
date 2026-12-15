// The case file (design-direction-v3 §4 "Case file"): the right pane of the case screens from 1181 px, the closed
// "Case details" disclosure below. A flat summary list: label in ink-3, value in ink, where it came from in small. A
// row whose value is not known yet is pending: its `source` then says what fills it ("Comes from your receipt").
// Pure: reads what the screen already holds, changes nothing.
import { fmt, t } from "@/i18n";
import { formatMoney } from "@/lib/checks/crossChecks";
import type { LocalCase } from "@/lib/store/db";
import type { ReviewField } from "@/lib/review/buildFields";
import type { Beats } from "@/lib/review/beats";
import type { CaseData } from "./data";
import { formatClockDay } from "./format";
import { chosenVictim } from "./victim";

export type CaseFileRow = {
  label: string;
  /** null: not known yet (rendered as the pending text, `source`, in ink-3) */
  value: string | null;
  /** where the value came from ("From your receipt"); for a pending row, what will fill it */
  source?: string;
  /** a value that needs the user (a mismatch): red */
  flag?: boolean;
  /** a standalone identifier (UTR): the mono face */
  mono?: boolean;
  /** a sentence, not a figure ("Next, then the verify link goes in your letter"): it wraps (the report's What's due) */
  plain?: boolean;
};

const k = t.shell.caseFile;
const L = k.label;

/** The extracted field values for `key`, once the details are extracted (none before). `open`: also a payment still
 *  waiting on the user (undecided), in transfer order: on Check its rows are shown for what they are, not dropped. */
function fieldsOf(data: CaseData | undefined, key: ReviewField["key"], open = false): ReviewField[] {
  const fs = (data?.fields ?? []).filter((f) => f.key === key && f.value.trim() && (open || !f.undecided));
  return open ? [...fs].sort((a, b) => (a.payIdx ?? 0) - (b.payIdx ?? 0)) : fs;
}

/** "UTR" is India's; an Indonesian receipt has a reference number. */
const refLabel = (c: LocalCase) => (c.country === "in" ? L.utr : L.ref);

function sourceOf(f: ReviewField): string | undefined {
  if (f.confirmed) return k.source.confirmed;
  if (f.source.kind === "receipt") return k.source.receipt;
  if (f.source.kind === "chat") return k.source.chat;
  return undefined;
}

/**
 * The field ids the user has answered on Check: the numbers they confirmed as a group or edited. A field's own
 * `confirmed` is not that: buildFields sets it on a field that needs no confirming (review I-1), so the Check case file
 * reads the beats instead.
 */
export function answeredOnCheck(b: Pick<Beats, "numbers">): Set<string> {
  return new Set(b.numbers.filter((r) => r.confirmed || r.edited).map((r) => r.field.id));
}

/** On Check: where the value came from, until the user answers it there (or typed it themselves). */
function checkSourceOf(answered: ReadonlySet<string>) {
  return (f: ReviewField): string | undefined => {
    if (f.source.kind === "user" || answered.has(f.id)) return k.source.confirmed;
    if (f.source.kind === "receipt") return k.source.receipt;
    if (f.source.kind === "chat") return k.source.chat;
    return undefined;
  };
}

/** A row from the extracted fields, else pending with `pending` as its note. */
function fromFields(
  label: string,
  data: CaseData | undefined,
  key: ReviewField["key"],
  pending: string,
  show: (v: string) => string = (v) => v,
  mono = false,
  src: (f: ReviewField) => string | undefined = sourceOf,
  open = false,
): CaseFileRow {
  const fs = fieldsOf(data, key, open);
  if (!fs.length) return { label, value: null, source: pending };
  const values = [...new Set(fs.map((f) => show(f.value.trim())))];
  return { label, value: values.join(", "), source: src(fs[0]), ...(mono ? { mono } : {}) };
}

function paidAt(c: LocalCase): CaseFileRow {
  if (!c.scamAt) return { label: L.paidAt, value: t.caseHome.details.paidUnknown };
  return { label: L.paidAt, value: formatClockDay(c.scamAt, c.tz), source: c.scamAtSource === "receipt" ? k.source.receipt : k.source.told };
}

/** "Chat and one receipt", "2 receipts", "Chat". */
function filesSource(files: CaseData["files"]): string | undefined {
  const chat = files.some((f) => f.kind === "chat_export");
  const n = files.filter((f) => f.kind !== "chat_export").length;
  const receipts = n === 0 ? "" : n === 1 ? k.oneReceipt : fmt(k.nReceipts, { n });
  if (chat) return receipts ? fmt(k.filesChatAnd, { receipts }) : k.filesChat;
  return receipts ? receipts.charAt(0).toUpperCase() + receipts.slice(1) : undefined;
}

/**
 * The amount on the Check step (build.py CF_CHECK): while the receipt and the chat disagree, both amounts in red ("₹49,999
 * or ₹50,000", "Receipt and chat disagree"); once the user answers, the amount they chose ("You chose the receipt", or
 * "Confirmed by you" for the chat's or a typed amount).
 */
function checkAmount(data: CaseData | undefined, money: (v: string) => string, pending: string, src: (f: ReviewField) => string | undefined): CaseFileRow[] {
  // every transfer, the ones still waiting on the user too (review T9b I1: an open transfer was dropped, so the other
  // transfer's amount stood alone beside "Transfer 1" on the page)
  const fs = fieldsOf(data, "payment.amount", true);
  if (!fs.length) return [{ label: L.amount, value: null, source: pending }];
  return fs.map((f, i) => {
    const label = fs.length > 1 ? fmt(L.transfer, { n: i + 1 }) : L.amount;
    if (f.sides && !f.chose)
      return { label, value: fmt(k.either, { a: money(f.sides.receipt.value), b: money(f.sides.chat.value) }), source: k.source.disagree, flag: true };
    // "How much did you send here?" not answered yet (or a payment waiting for keep / remove): not confirmed, so no value
    if (f.undecided) return { label, value: null, source: k.pending.open };
    if (f.chose) return { label, value: money(f.value), source: f.chose === "receipt" && f.value === f.sides?.receipt.value ? k.source.choseReceipt : k.source.confirmed };
    return { label, value: money(f.value), source: src(f) };
  });
}

/** The case file's rows on the case home (what the case is), the evidence step (what has been added) or the Check step
 *  (what the user is confirming, with the live answers). `answered` (Check): the field ids the user has answered there
 *  (answeredOnCheck); the rest say where they came from. */
export function caseFileRows(c: LocalCase, data: CaseData | undefined, at: "home" | "evidence" | "check", answered: ReadonlySet<string> = new Set()): CaseFileRow[] {
  const money = (v: string) => formatMoney(v, c.country);
  if (at === "check") {
    const pending = k.pending.extract;
    const src = checkSourceOf(answered);
    const amounts = checkAmount(data, money, pending, src);
    const rows = [
      ...amounts,
      paidAt(c),
      fromFields(refLabel(c), data, "payment.ref", pending, (v) => v, true, src, true),
      paidTo(data, pending, true, src),
      fromFields(L.bank, data, "victim.bank", pending, (v) => v, false, src),
      fromFields(L.scamType, data, "scam.type", pending, (v) => v, false, src),
    ];
    // a row with nothing to show on this case (no UTR on an Indonesian receipt, no bank read) is left out, not pending:
    // the details are extracted by now
    return rows.filter((r, i) => i < amounts.length + 1 || r.value !== null);
  }
  if (at === "home") {
    const pending = k.pending.receipt;
    return [
      { label: L.for, value: c.role === "victim" ? t.caseHome.details.roleVictim : t.caseHome.details.roleFamily },
      { label: L.reportingTo, value: k.reportingTo[c.country] },
      paidAt(c),
      { label: L.tz, value: (t.start.tz.short as Record<string, string>)[c.tz] ?? c.tz },
      fromFields(L.amount, data, "payment.amount", pending, money),
      paidTo(data, pending),
    ];
  }
  const files = data?.files ?? [];
  const pending = k.pending.extract;
  return [
    files.length ? { label: L.files, value: fmt(k.files, { n: files.length }), source: filesSource(files) } : { label: L.files, value: null, source: k.pending.files },
    paidAt(c),
    fromFields(L.amount, data, "payment.amount", pending, money),
    fromFields(refLabel(c), data, "payment.ref", pending, (v) => v, true),
    paidTo(data, pending),
  ];
}

/** Who the money went to: the UPI ID, else the account. `receipt`: only what a receipt shows (on Check the chat's
 *  identifiers are still questions, so the payee is the receipt's), else any. */
function paidTo(data: CaseData | undefined, pending: string, receipt = false, src: (f: ReviewField) => string | undefined = sourceOf): CaseFileRow {
  const own = receipt && data ? { ...data, fields: data.fields?.filter((f) => f.source.kind === "receipt") } : data;
  const pick = receipt && !fieldsOf(own, "suspect.upi").length && !fieldsOf(own, "suspect.account").length ? data : own;
  const key = fieldsOf(pick, "suspect.upi").length ? "suspect.upi" : "suspect.account";
  return fromFields(L.paidTo, pick, key, pending, (v) => v, false, src);
}

/** "Meera's case" once the user has said which sender in the chat is the victim; "Your case" before. */
export function caseName(c: LocalCase, data: CaseData | undefined): string {
  void c;
  const victim = chosenVictim(data?.chat);
  const first = victim?.trim().split(/\s+/)[0];
  return first && /\p{L}/u.test(first) ? fmt(t.shell.caseOf, { name: first }) : t.shell.yourCase;
}
