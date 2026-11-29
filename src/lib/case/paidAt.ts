// When the user did not say when they paid ("not sure", or they left the start page's default "now"), the case's
// payment time follows the earliest confirmed receipt time, so the clock and the bank deadline count from the real
// payment. A time the user gave, and a demo case's (its files are dated from it), are never changed.
import { parseTime } from "@/lib/checks/crossChecks";
import type { ReviewField } from "@/lib/review/buildFields";
import type { LocalCase } from "@/lib/store/db";

/** The new payment instant (ISO), or null when nothing should change. */
export function paidAtFromReceipt(c: Pick<LocalCase, "scamAt" | "scamAtSource" | "tz">, fields: ReviewField[]): string | null {
  const followsReceipt = !c.scamAt || c.scamAtSource === "default" || c.scamAtSource === "receipt";
  if (!followsReceipt) return null;
  const times = fields
    .filter((f) => f.key === "payment.time" && f.source.kind === "receipt" && f.value.trim())
    .map((f) => parseTime(f.value, c.tz))
    .filter((x): x is number => x !== null);
  if (!times.length) return null;
  const at = Math.min(...times);
  if (c.scamAt && Math.abs(Date.parse(c.scamAt) - at) < 60_000) return null;
  return new Date(at).toISOString();
}
