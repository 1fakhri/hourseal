// Indonesian bank / e-wallet lookup and account-length check. An unknown bank or a length outside
// the known range is needs-check, never mismatch: only a cross-check between two sources mismatches.
import { digitsOf } from "@/lib/privacy/detect";
import data from "./idBanks.json";
import type { CheckResult } from "./types";

export type IdBank = {
  code: string;
  name: string;
  aliases: string[];
  accountLength?: [number, number];
  type: "bank" | "ewallet";
};

const BANKS = data.banks as IdBank[];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function findIdBank(name: string): IdBank | null {
  const n = norm(name);
  if (!n) return null;
  return BANKS.find((b) => b.aliases.some((a) => norm(a) === n) || b.code.toLowerCase() === n) ?? null;
}

export function checkIdBank(name: string): CheckResult {
  return findIdBank(name)
    ? { status: "ok" }
    : { status: "needs-check", reason: "We do not recognise this bank. Check the name on the receipt." };
}

/** Account number length for a known bank. Wallets are phone numbers (9-13 digits). */
export function checkIdAccount(bankName: string, account: string): CheckResult {
  const bank = findIdBank(bankName);
  const n = digitsOf(account).length;
  if (!bank) return { status: "needs-check", reason: "Unknown bank, so the account length cannot be checked." };
  if (bank.type === "ewallet") {
    return n >= 9 && n <= 13
      ? { status: "ok" }
      : { status: "needs-check", reason: `${bank.name} accounts are phone numbers; this has ${n} digits.` };
  }
  if (!bank.accountLength) return { status: "needs-check", reason: `No known account length for ${bank.name}.` };
  const [lo, hi] = bank.accountLength;
  if (n >= lo && n <= hi) return { status: "ok" };
  const want = lo === hi ? `${lo}` : `${lo} to ${hi}`;
  return { status: "needs-check", reason: `${bank.name} accounts usually have ${want} digits; this has ${n}.` };
}
