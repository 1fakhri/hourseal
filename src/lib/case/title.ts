// The case's title on the case home: what's at stake, once the details are extracted ("₹49,999 sent by UPI",
// "Rp 4.000.000 in 2 transfers"). Before the extraction, the receipts as read (UI gate 2, m30: the home never says
// "Your case" once a receipt is read); null with neither.
import { formatMoney, type CountryCode } from "@/lib/checks/crossChecks";
import type { ReceiptSlot } from "@/lib/case/data";
import type { ReviewField } from "@/lib/review/buildFields";

export function caseTitle(fields: ReviewField[] | undefined, country: CountryCode, receipts?: ReceiptSlot[]): string | null {
  const amounts = (fields ?? []).filter((f) => f.key === "payment.amount" && f.value.trim());
  if (!amounts.length) return receiptTitle(receipts, country);
  // one amount per payment (the receipt's value when the review chose it)
  const byPay = new Map<number, string>();
  amounts.forEach((f, i) => {
    const k = f.payIdx ?? i;
    if (!byPay.has(k)) byPay.set(k, f.value.trim());
  });
  let cents = 0;
  for (const v of byPay.values()) {
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v);
    if (!m) return null;
    cents += Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  }
  const total = formatMoney((cents / 100).toFixed(2), country);
  if (byPay.size > 1) return `${total} in ${byPay.size} transfers`;
  const upi = country === "in" && (fields ?? []).some((f) => f.key === "suspect.upi" && f.value.trim());
  return `${total} sent by ${upi ? "UPI" : "bank transfer"}`;
}

/** The title from the receipts alone: one payment per readable receipt. */
function receiptTitle(receipts: ReceiptSlot[] | undefined, country: CountryCode): string | null {
  const read = (receipts ?? []).filter((r) => !r.failed && /^\d+(?:\.\d{1,2})?$/.test(r.fields?.amount?.value?.trim() ?? ""));
  if (!read.length) return null;
  const cents = read.reduce((n, r) => n + Math.round(Number(r.fields.amount!.value.trim()) * 100), 0);
  const total = formatMoney((cents / 100).toFixed(2), country);
  if (read.length > 1) return `${total} in ${read.length} transfers`;
  const upi = country === "in" && read.some((r) => r.fields.payee?.value.includes("@"));
  return `${total} sent by ${upi ? "UPI" : "bank transfer"}`;
}
