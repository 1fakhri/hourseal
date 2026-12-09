// Presentation of "What the AI sees": the tokenized chat (exactly what is sent) read back as chat bubbles, with
// human times and the receipt values in the country's format. Pure; it never changes what is sent.
import { fmt, t } from "@/i18n";
import { parseChatLines } from "@/lib/ai/prompt";
import { TOKEN_SRC } from "@/lib/privacy/tokens";
import type { CountryCode } from "@/lib/checks/crossChecks";
import { formatAmount, formatClock, formatShortWhen, formatWhen } from "./format";

export type Bubble = { id: string; sender: string; system: boolean; text: string; time: string };

/**
 * "20 Nov, 9:41 PM". While the chat's date order is still a question (`ambiguous`: "Day first or Month first?"
 * not answered), the date is shown as the export wrote it and marked: "05/11 (choose above), 9:41 PM". The chat
 * was read day first by default, so the ISO day and month are the export's first and second numbers.
 */
export function bubbleTime(at: string, tz: string, ambiguous: boolean): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at);
  if (ambiguous && m) return `${fmt(t.evidence.aiSees.chooseAbove, { date: `${m[3]}/${m[2]}` })}, ${formatClock(at, tz)}`;
  return formatShortWhen(at, tz);
}

/** The sent chat text (formatChatForAi, tokenized) as one bubble per message. */
export function chatBubbles(chat: string, tz: string, ambiguous: boolean): Bubble[] {
  if (!chat) return [];
  return parseChatLines(chat).map((l) => ({ id: l.id, sender: l.sender, system: l.system, text: l.text, time: bubbleTime(l.at, tz, ambiguous) }));
}

/** A receipt value as people read it: "₹49,999", "Rp 2.500.000", "20 Nov 2026, 9:41 PM"; anything else as is. */
export function receiptValue(key: string, value: string, country: CountryCode, tz: string): string {
  if (key === "amount") return formatAmount(value, country);
  if (key === "time") return formatWhen(value, tz);
  return value;
}

const TOKEN_G = new RegExp(TOKEN_SRC, "g");
/**
 * "Hidden here": each distinct label once, counted by its kind, in what is sent (the chat and the receipt). The
 * counts follow the tokenizer's kinds (UI gate 2, M1): a case number is a case number, never an account.
 */
export function hiddenByKind(texts: string[]): Map<string, number> {
  const seen = new Set<string>();
  const out = new Map<string, number>();
  for (const s of texts)
    for (const [tok] of s.matchAll(TOKEN_G)) {
      if (seen.has(tok)) continue;
      seen.add(tok);
      const k = tok.slice(1, tok.lastIndexOf("-"));
      out.set(k, (out.get(k) ?? 0) + 1);
    }
  return out;
}
