// The landing's evidence, taken from the India demo case rather than written for the page: the receipt as the demo
// draws it (lib/demo/timeline demoReceipts, public/demo/in-receipt.png), the chat lines of public/demo/in-chat.zip, and
// the bank letter as the real playbook renders it (lib/playbooks/in, renderPlaybook) once the user has answered Check
// with the receipt's amount.
import { indiaPlaybook } from "@/lib/playbooks/in";
import { renderPlaybook } from "@/lib/playbooks/render";
import type { FieldKey, ReviewField } from "@/lib/review/buildFields";
import { formatClock } from "@/lib/case/format";
import { demoReceipts } from "./timeline";

/** The demo chat's own timeline: the case opened at 10:16 PM IST on 20 Nov 2026, the payment 12 minutes earlier. */
const OPENED = "2026-11-20T22:16:00+05:30";
const TZ = "Asia/Kolkata";

export type LandingReceipt = { amount: string; paidTo: string; upi: string; from: string; utr: string; time: string };

/**
 * The India demo receipt: "₹49,999.00 paid to Rohan Verma", its UPI ID, payer, UTR and the time of day only. No date
 * (taste-7 ruling 11): the live demo case is dated the day it is opened, so a fixed date here would contradict it.
 */
export function landingReceipt(): LandingReceipt {
  const r = demoReceipts("in", new Date(OPENED).toISOString())[0];
  const row = (k: string) => r.rows.find(([label]) => label === k)?.[1] ?? "";
  return {
    amount: r.amount,
    paidTo: r.heading[0],
    upi: r.heading[1].replace(/^UPI ID:\s*/, ""),
    from: row("From"),
    utr: row("UTR"),
    time: formatClock(new Date(Date.parse(OPENED) - 12 * 60_000).toISOString(), TZ),
  };
}

let n = 0;
const fld = (key: FieldKey, value: string): ReviewField => ({ id: `${key}:${++n}`, key, label: key, value, source: { kind: "user" }, status: "ok", confirmed: true });

/**
 * The first lines of the demo case's bank letter, as the playbook renders it, up to and including the payment row: a
 * clean break (complete lines only; the PDF has the rest).
 */
export function landingLetter(): string[] {
  const rc = landingReceipt();
  const paidAt = new Date(Date.parse(OPENED) - 12 * 60_000).toISOString();
  const fields: ReviewField[] = [
    fld("payment.amount", "49999"),
    fld("payment.time", paidAt),
    fld("payment.ref", rc.utr),
    fld("suspect.upi", rc.upi),
    fld("victim.account", "XXXX4821"),
    fld("victim.bank", "Kotak Mahindra Bank"),
  ];
  const letter = renderPlaybook(indiaPlaybook, fields, { country: "in", role: "victim", tz: TZ, openedAt: OPENED }).letters.find((l) => l.id === "bank-letter");
  // the payment's day said relatively ("today at 10:04 PM"): a fixed date would contradict the live demo case, which is
  // dated the day it is opened (R4 re-review: the payment row still read "20 Nov 2026")
  const lines = (letter?.text ?? "").split("\n").map((l) => l.replace(/\bon \d{1,2} [A-Z][a-z]{2} \d{4}, /g, "today at ").replace(/\b\d{1,2} [A-Z][a-z]{2} \d{4}, /g, "today, "));
  const end = lines.findIndex((l) => /^1\. /.test(l));
  return lines.slice(0, end >= 0 ? end + 1 : 10);
}
