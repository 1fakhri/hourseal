// IFSC: 4 letters, a zero, then 6 letters or digits (e.g. SBIN0001234). Format only; no bank lookup.
import type { CheckResult } from "./types";

export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function checkIfsc(value: string): CheckResult {
  const v = value.trim().toUpperCase();
  if (IFSC_RE.test(v)) return { status: "ok" };
  return { status: "needs-check", reason: "An IFSC has 4 letters, a zero, then 6 letters or digits." };
}
