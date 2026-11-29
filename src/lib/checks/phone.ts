// Phone check via the shared detector's PH classification (security-recipes §7), for both countries.
import { detect, digitsOf } from "@/lib/privacy/detect";
import type { CheckResult } from "./types";

const isPhone = (v: string) => {
  const d = detect(v);
  return d.length === 1 && d[0].kind === "PH";
};

export function checkPhone(value: string): CheckResult {
  const v = value.trim();
  const digits = digitsOf(v);
  // a country-code number typed without "+" is still a phone number
  if (isPhone(v) || (!v.startsWith("+") && /^(?:62|91)/.test(digits) && isPhone("+" + digits))) return { status: "ok" };
  return { status: "needs-check", reason: "This phone number does not have the usual length or prefix." };
}
