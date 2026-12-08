// What tells two cases apart on My cases: how much was paid and to whom, with the scammer's UPI ID or account
// masked (the list can be seen over a shoulder). Read from the details the user confirmed, or from the receipt
// before the AI step. Device only: nothing here is sent anywhere.
import { fmt, t } from "@/i18n";
import type { CountryCode } from "@/lib/checks/crossChecks";
import type { ReviewField } from "@/lib/review/buildFields";
import { formatAmount } from "./format";

type ReceiptLike = { fields?: Record<string, { value: string } | null | undefined> | null };
export type SummaryInput = { country: CountryCode; fields?: ReviewField[]; receipts?: ReceiptLike[] };
export type CaseSummary = { amount?: string; payee?: string; line?: string };

const k = t.cases.summary;
const UPI = /^([^@\s]+)@([a-z0-9.]+)$/i;

// a phone number as the payee (an Indonesian e-wallet: 08…, 62 8…, or any number written with a "+" country code)
const PHONE = /^(?:\+\d{8,15}|08\d{8,11}|628\d{8,11})$/;

/**
 * "rb•••@oksbi" for a UPI ID; "account ending 6375" for an account number; "phone ending 7890" for a phone number.
 * undefined when there is nothing to show, or the number is so short its last four would be most of it.
 */
export function maskPayee(value: string): string | undefined {
  const v = value.trim();
  const upi = UPI.exec(v);
  if (upi) return `${upi[1].slice(0, upi[1].length > 3 ? 2 : 1)}•••@${upi[2]}`;
  const digits = v.replace(/[\s().-]/g, "");
  if (PHONE.test(digits)) return fmt(k.phone, { last4: digits.slice(-4) });
  if (/^\d{6,}$/.test(digits)) return fmt(k.account, { last4: digits.slice(-4) });
  return undefined;
}

/** a detail the user confirmed (the Check step's answers); an unconfirmed AI guess never names a case */
const first = (fields: ReviewField[] | undefined, key: ReviewField["key"]) => fields?.find((f) => f.key === key && f.confirmed && f.value.trim())?.value;
const fromReceipts = (receipts: ReceiptLike[] | undefined, key: string) =>
  receipts?.map((r) => r.fields?.[key]?.value?.trim()).find((v) => v && maskPayee(v));

export function caseSummary({ country, fields, receipts }: SummaryInput): CaseSummary {
  const rawAmount = first(fields, "payment.amount") ?? receipts?.map((r) => r.fields?.amount?.value?.trim()).find(Boolean);
  const amount = rawAmount ? formatAmount(rawAmount, country) : undefined;
  const rawPayee = first(fields, "suspect.upi") ?? first(fields, "suspect.account") ?? fromReceipts(receipts, "payee") ?? fromReceipts(receipts, "account");
  const payee = rawPayee ? maskPayee(rawPayee) : undefined;
  const line = amount && payee ? fmt(k.both, { amount, payee }) : amount ? amount : payee ? fmt(k.payee, { payee }) : undefined;
  return { amount, payee, line };
}
