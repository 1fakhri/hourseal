// Who is the victim in a tokenized chat, and which tokens are the victim's own. Shared by the
// deterministic rules and by the output check for every AI provider (one definition, recipes §7).
import type { ChatLine } from "./prompt";
import { TOKEN_SRC, type ExtractionInput } from "./schema";

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
export const tokensIn = (text: string): string[] => [...text.matchAll(TOKEN_G)].map((m) => m[0]);
export const kindOf = (t: string) => t.slice(1, t.lastIndexOf("-"));

// Money the sender says they already sent (English / Indonesian), not a request to send.
export const PAID_RE =
  /\b(?:transferred|paid|i (?:have )?sent|have sent|sudah\s+(?:saya\s+)?(?:transfer|tf|kirim|bayar)|telah\s+(?:saya\s+)?(?:transfer|kirim|bayar))\b/i;

/**
 * The victim's sender token: whoever first says they paid; otherwise the first sender who never
 * shares a UPI/ACC token. Undefined when neither applies. A heuristic: the user confirms every
 * field on the review screen.
 */
export function identifyVictim(lines: ChatLine[]): string | undefined {
  const people = lines.filter((m) => !m.system);
  const paid = people.find((m) => PAID_RE.test(m.text));
  if (paid) return paid.sender;
  const sharesDest = (m: ChatLine) => tokensIn(m.text).some((t) => kindOf(t) === "UPI" || kindOf(t) === "ACC");
  return people.find((m) => !people.some((n) => n.sender === m.sender && sharesDest(n)))?.sender;
}

/**
 * Tokens that belong to the victim: the receipt's payer, plus every token the victim's own messages
 * introduced (first seen as or in a victim message; system lines don't count). A token on the
 * receipt's payee side is evidence of where the money went, so it never counts as the victim's.
 */
export function victimOwnTokens(lines: ChatLine[], victim: string | undefined, receipt: ExtractionInput["receipt"]): Set<string> {
  const own = new Set<string>();
  const seen = new Set<string>();
  for (const m of lines) {
    if (m.system) continue;
    for (const t of [m.sender, ...tokensIn(m.text)]) {
      if (!t || seen.has(t)) continue;
      seen.add(t);
      if (victim !== undefined && m.sender === victim) own.add(t);
    }
  }
  for (const k of ["payee", "account", "payeeName", "ref"] as const) {
    for (const t of tokensIn(receipt[k] ?? "")) own.delete(t);
  }
  for (const t of tokensIn(receipt.payer ?? "")) own.add(t);
  return own;
}
