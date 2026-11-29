// UPI handle check. Uses the shared detector (security-recipes §7): the whole value must be
// recognised as a single UPI handle by the same parser that tokenizes chats.
import { detect } from "@/lib/privacy/detect";
import type { CheckResult } from "./types";

export function checkUpi(value: string): CheckResult {
  const v = value.trim();
  const d = detect(v);
  if (d.length === 1 && d[0].kind === "UPI" && d[0].start === 0 && d[0].end === v.length) return { status: "ok" };
  return { status: "needs-check", reason: "This does not look like a UPI ID (name@bank)." };
}
