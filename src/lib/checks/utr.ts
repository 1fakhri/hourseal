// UPI reference (UTR / RRN): exactly 12 digits. Separators (spaces, dashes) are tolerated.
import { digitsOf } from "@/lib/privacy/detect";
import type { CheckResult } from "./types";

export function checkUtr(value: string): CheckResult {
  const v = value.trim();
  if (!/^[\d\s\-.]+$/.test(v)) return { status: "needs-check", reason: "A UTR has only digits." };
  const n = digitsOf(v).length;
  if (n !== 12) return { status: "needs-check", reason: `A UTR has 12 digits; this has ${n}.` };
  return { status: "ok" };
}
