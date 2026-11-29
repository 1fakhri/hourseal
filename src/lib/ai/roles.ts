// Who is the victim in a tokenized chat, and how suspect entries that may be the victim's own
// details are treated. Shared by the deterministic rules and the output check for every AI
// provider (one definition, recipes §7).
//
// Policy (missing the real suspect is worse than listing an extra one: the review screen can remove
// an extra entry but cannot recover a missing one):
// - exclude (entry dropped): tokens in the receipt's `payer`; the confirmed `victimSender`; and,
//   only when the victim IS that confirmed victimSender, a token their own message introduces with
//   "my account / my UPI / rekening saya / nomor saya / hubungi saya" immediately before it ("my
//   account is [ACC-1]", never "from my account to [ACC-1]").
// - review (kept, `needsReview: true`): any other token first introduced by the victim's messages
//   (e.g. "I paid [UPI-1] ₹50,000" when the UPI came by phone), and "my account [ACC-1]" tokens when
//   the victim is only guessed: a guess can be the scammer ("I sent you my account…", "Sudah saya
//   transfer, kembalikan ke rekening saya…" in refund and fake-buyer scams).
import type { ChatLine } from "./prompt";
import { isCaseNumberAt } from "@/lib/privacy/detect";
import type { Kind } from "@/lib/privacy/tokens";
import { TOKEN_SRC, type ExtractionInput } from "./schema";

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
export const tokensIn = (text: string): string[] => [...text.matchAll(TOKEN_G)].map((m) => m[0]);
export const kindOf = (t: string) => t.slice(1, t.lastIndexOf("-"));

// First person + past tense. English also needs something right after the verb: for "paid" and
// "transferred" an amount or a destination token ("I have transferred ₹50,000", "I paid [UPI-1]");
// for "sent" an amount only, because "I sent you my account [ACC-1]" is a scammer's line. So openers
// such as "your duty is not paid" or "I sent you the KYC form" never match. Indonesian perfective
// forms with an explicit "saya/aku" ("Sudah saya transfer.") are accepted as they are (the demo
// chat says only that); a wrong guess here only moves tokens to review, never to exclude.
const I_DID = String.raw`\bI(?:'ve| have| had)?(?:\s+(?:just|already|now))?\s+`;
const AMOUNT = String.raw`(?:₹|\bRs\b|\bRp\b|\bINR\b|\bIDR\b)`;
// the start of a payment-destination token ("[UPI-", "[ACC-", "[PH-")
const DEST_KINDS: Kind[] = ["UPI", "ACC", "PH"];
const DEST_TOKEN_START = String.raw`\[(?:${DEST_KINDS.join("|")})-\d`;
export const PAID_RE = new RegExp(
  String.raw`${I_DID}(?:paid|transferred)\b[^\n]{0,30}?(?:${AMOUNT}|${DEST_TOKEN_START})` +
    String.raw`|${I_DID}sent\b[^\n]{0,30}?${AMOUNT}` +
    String.raw`|\b(?:sudah|telah|udah)\s+(?:saya|aku)\s+(?:transfer|tf|kirim|bayar)\b` +
    String.raw`|\b(?:saya|aku)\s+(?:sudah|telah|udah)\s+(?:transfer|tf|kirim|bayar)\b`,
  "i",
);

// "this is mine" phrases, only in the victim's own messages: they exclude a token when the victim
// is the confirmed victimSender, and only flag it (needsReview) when the victim is guessed.
// The phrase must END the text before the token, followed only by a connector ("is", ":", "no.",
// "di" …): "my account is [ACC-3]" and "rekening saya: [ACC-3]" claim the token, while "from my
// account to [ACC-1]" or "dari rekening saya ke [ACC-1]" name a destination and claim nothing.
const MINE_PHRASE =
  String.raw`(?:\b(?:my|mine)\s+(?:own\s+)?(?:bank\s+)?(?:account|a\/c|acct|upi(?:\s*id)?|number|phone(?:\s+number)?|mobile(?:\s+number)?|no\.?)` +
  String.raw`|\brekening\s+saya|\bnomor\s+(?:hp\s+|wa\s+|rekening\s+)?saya|\bno\.?\s*(?:hp|rek(?:ening)?|wa)\s+saya|\bhubungi\s+saya)`;
const MINE_CONNECTOR = String.raw`(?:is|no\.?|number|id|di|adalah|yaitu|ini)`;
const MINE_TAIL_RE = new RegExp(String.raw`${MINE_PHRASE}(?<gap>(?:\s+${MINE_CONNECTOR}){0,2}\s*[:=\-]?\s*)$`, "i");
// Defensive: a direction word between the phrase and the token always means "paid to", never "mine".
const DIRECTION_RE = /\b(?:to|into|ke|ka|kepada|untuk)\b/i;

/** The victim's sender token: the confirmed `victimSender` if it sends in this chat; else whoever
 * first says they paid; else the first sender who never shares a UPI/ACC token. */
export function identifyVictim(lines: ChatLine[], victimSender?: string): string | undefined {
  const people = lines.filter((m) => !m.system);
  if (victimSender && people.some((m) => m.sender === victimSender)) return victimSender;
  const paid = people.find((m) => PAID_RE.test(m.text));
  if (paid) return paid.sender;
  const sharesDest = (m: ChatLine) => tokensIn(m.text).some((t) => kindOf(t) === "UPI" || kindOf(t) === "ACC");
  return people.find((m) => !people.some((n) => n.sender === m.sender && sharesDest(n)))?.sender;
}

/** Tokens a "my account / nomor saya …" phrase claims, in one message: the phrase must immediately
 * precede the token (only a connector such as "is" or ":" between), on the same line, within 40
 * characters, with no other token in between. */
function claimedAsMine(text: string): string[] {
  const out: string[] = [];
  let prevEnd = 0;
  for (const m of text.matchAll(TOKEN_G)) {
    const lineStart = text.lastIndexOf("\n", m.index) + 1;
    const from = Math.max(prevEnd, lineStart, m.index - 40);
    const hit = MINE_TAIL_RE.exec(text.slice(from, m.index));
    if (hit && !DIRECTION_RE.test(hit.groups?.gap ?? "")) out.push(m[0]);
    prevEnd = m.index + m[0].length;
  }
  return out;
}

/**
 * ACC tokens the chat only ever introduces as a case, FIR, complaint or acknowledgement number ("FIR No. MCC/[ACC-7]"):
 * the detector names these CASE, but a token from an older tokenization (or a missed keyword form) may still be ACC.
 * Kept for the user to decide (review, with a "looks like a case number" note), never dropped and never a plain suspect.
 */
export function caseNumberTokens(lines: ChatLine[]): Set<string> {
  const seen = new Map<string, boolean>();
  for (const m of lines) {
    for (const hit of m.text.matchAll(TOKEN_G)) {
      const t = hit[0];
      if (kindOf(t) !== "ACC") continue;
      const asCase = isCaseNumberAt(m.text, hit.index, hit.index + t.length);
      seen.set(t, (seen.get(t) ?? true) && asCase);
    }
  }
  return new Set([...seen].filter(([, c]) => c).map(([t]) => t));
}

/** A suspect the policy lists whatever the model says: a case-like number on the scammer's side, for the user to decide. */
export type ForcedSuspect = { token: string; kind: "ACC" | "CASE"; sourceIds: string[]; caseLike: boolean };
export type SuspectPolicy = {
  victim: string | undefined;
  exclude: Set<string>;
  review: Set<string>;
  caseLike: Set<string>;
  /** every case-keyword number the other side writes (a CASE token, or an account named after a case keyword) */
  forced: ForcedSuspect[];
};

export function suspectPolicy(lines: ChatLine[], input: Pick<ExtractionInput, "receipt" | "victimSender">): SuspectPolicy {
  const victim = identifyVictim(lines, input.victimSender);
  const confirmed = input.victimSender !== undefined && victim === input.victimSender;
  // the payer side of the receipt is the victim's own: never a suspect
  const exclude = new Set<string>([input.receipt.payer, input.receipt.payerName, input.receipt.payerAccount].flatMap((v) => tokensIn(v ?? "")));
  if (input.victimSender) exclude.add(input.victimSender);

  const review = new Set<string>();
  const seen = new Set<string>();
  for (const m of lines) {
    if (m.system) continue;
    const mine = victim !== undefined && m.sender === victim;
    // "my account [ACC-n]" excludes only for the user-confirmed sender; for a guessed victim it flags
    if (mine) for (const t of claimedAsMine(m.text)) (confirmed ? exclude : review).add(t);
    for (const t of [m.sender, ...tokensIn(m.text)]) {
      if (!t || seen.has(t)) continue;
      seen.add(t);
      if (mine) review.add(t);
    }
  }
  for (const t of exclude) review.delete(t);
  // the receipt confirms where the money went: a payee-side token needs no extra review
  for (const k of ["payee", "account", "payeeName"] as const) for (const t of tokensIn(input.receipt[k] ?? "")) review.delete(t);
  // a case or FIR number (a CASE token, or an ACC token only ever introduced as one) is never dropped: the scammer
  // writes the chat, so the user decides, with a plain note
  const caseLike = caseNumberTokens(lines);
  for (const m of lines) for (const t of tokensIn(m.text)) if (kindOf(t) === "CASE") caseLike.add(t);
  for (const t of caseLike) if (!exclude.has(t)) review.add(t);
  // the scammer writes the chat: nothing they call a case number may drop out of the suspects. Every CASE token, and
  // every account written right after a case keyword ("Case number [ACC-1]. Transfer the fee here."), on a line the
  // victim did not write, is listed for the user to decide.
  const forced = new Map<string, ForcedSuspect>();
  for (const m of lines) {
    if (m.system || (victim !== undefined && m.sender === victim)) continue;
    for (const hit of m.text.matchAll(TOKEN_G)) {
      const t = hit[0];
      const k = kindOf(t);
      if (exclude.has(t) || (k !== "CASE" && !(k === "ACC" && isCaseNumberAt(m.text, hit.index)))) continue;
      const prev = forced.get(t);
      if (prev) {
        if (!prev.sourceIds.includes(m.id) && prev.sourceIds.length < 20) prev.sourceIds.push(m.id);
      } else forced.set(t, { token: t, kind: k as "ACC" | "CASE", sourceIds: [m.id], caseLike: caseLike.has(t) });
      review.add(t);
    }
  }
  return { victim, exclude, review, caseLike, forced: [...forced.values()] };
}
