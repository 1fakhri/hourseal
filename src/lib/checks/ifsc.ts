// IFSC check. The pattern lives in the shared detector (security-recipes §7); this only asks it
// whether the whole value is one IFSC. Format only; no bank lookup.
import { detect } from "@/lib/privacy/detect";
import type { CheckResult } from "./types";

export function checkIfsc(value: string): CheckResult {
  const v = value.trim().toUpperCase();
  const d = detect(v);
  if (d.length === 1 && d[0].kind === "IFSC" && d[0].start === 0 && d[0].end === v.length) return { status: "ok" };
  return { status: "needs-check", reason: "An IFSC has 4 letters, a zero, then 6 letters or digits." };
}
