// The case file (design-direction-v3 §4 "Case file"): the right pane of the case screens from 1181 px, the closed
// "Case details" disclosure below. A flat summary list: label in ink-3, value in ink, where it came from in small. A
// row whose value is not known yet is pending: its `source` then says what fills it ("Comes from your receipt").
// Pure: reads what the screen already holds, changes nothing.
import { fmt, t } from "@/i18n";
import { formatMoney } from "@/lib/checks/crossChecks";
import type { LocalCase } from "@/lib/store/db";
import type { ReviewField } from "@/lib/review/buildFields";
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
};

const k = t.shell.caseFile;
const L = k.label;

/** The extracted field values for `key`, once the details are extracted (none before). */
function fieldsOf(data: CaseData | undefined, key: ReviewField["key"]): ReviewField[] {
  return (data?.fields ?? []).filter((f) => f.key === key && f.value.trim() && !f.undecided);
}

function sourceOf(f: ReviewField): string | undefined {
  if (f.confirmed) return k.source.confirmed;
  if (f.source.kind === "receipt") return k.source.receipt;
  if (f.source.kind === "chat") return k.source.chat;
  return undefined;
}

/** A row from the extracted fields, else pending with `pending` as its note. */
function fromFields(label: string, data: CaseData | undefined, key: ReviewField["key"], pending: string, show: (v: string) => string = (v) => v, mono = false): CaseFileRow {
  const fs = fieldsOf(data, key);
  if (!fs.length) return { label, value: null, source: pending };
  const values = [...new Set(fs.map((f) => show(f.value.trim())))];
  return { label, value: values.join(", "), source: sourceOf(fs[0]), ...(mono ? { mono } : {}) };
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

/** The case file's rows on the case home (what the case is) or the evidence step (what has been added). */
export function caseFileRows(c: LocalCase, data: CaseData | undefined, at: "home" | "evidence"): CaseFileRow[] {
  const money = (v: string) => formatMoney(v, c.country);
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
    fromFields(L.utr, data, "payment.ref", pending, (v) => v, true),
    paidTo(data, pending),
  ];
}

/** Who the money went to: the UPI ID, else the account. */
function paidTo(data: CaseData | undefined, pending: string): CaseFileRow {
  const key = fieldsOf(data, "suspect.upi").length ? "suspect.upi" : "suspect.account";
  return fromFields(L.paidTo, data, key, pending);
}

/** "Meera's case" once the user has said which sender in the chat is the victim; "Your case" before. */
export function caseName(c: LocalCase, data: CaseData | undefined): string {
  void c;
  const victim = chosenVictim(data?.chat);
  const first = victim?.trim().split(/\s+/)[0];
  return first && /\p{L}/u.test(first) ? fmt(t.shell.caseOf, { name: first }) : t.shell.yourCase;
}
