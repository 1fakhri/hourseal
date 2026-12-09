// "Who are you in this chat?" (security review gate 2, H-1, S2b item 3): a chat is read only once the user has said
// which sender is the victim (them, or the person they help). Nothing guesses it: a scammer who opens with "I have sent
// ₹1 to verify your number" would otherwise be read as the victim. Pure: the evidence screen and its tests share it.
import { t } from "@/i18n";
import type { ChatSlot } from "./data";

const e = t.evidence;

/** The sender the user chose as the victim, when it is one of this chat's senders ("" or a stale name: none). */
export function chosenVictim(chat: Pick<ChatSlot, "senders" | "victim"> | null | undefined): string | undefined {
  const v = chat?.victim;
  return v && chat.senders.includes(v) ? v : undefined;
}

/**
 * Who the picker starts on when a chat is added: the user's earlier answer when that sender is in this chat; the demo's
 * victim (the demo flow gets no extra tap); else nobody, and the user must choose. Never the only sender of a one-sender
 * chat (re-check X5): that is often the scammer (the victim answered by call), and a chosen victim's own names and
 * accounts are left out of the suspects. An earlier "I'd rather not say" (saved as "") no longer counts as an answer.
 */
export function initialVictim(senders: string[], prev: string | undefined, demoVictim?: string): string | undefined {
  if (prev && senders.includes(prev)) return prev;
  if (demoVictim && senders.includes(demoVictim)) return demoVictim;
  return undefined;
}

/** Why "Extract the details" waits, in the user's words; null when it doesn't. */
export function extractWait(s: { hasInput: boolean; busy: boolean; needsOrder: boolean; chat: Pick<ChatSlot, "senders" | "victim"> | null | undefined }): string | null {
  if (!s.hasInput) return e.extract.needs;
  if (s.busy) return e.extract.waitOcr;
  if (s.needsOrder) return e.extract.chooseOrder;
  if (s.chat && !chosenVictim(s.chat)) return e.extract.chooseVictim;
  return null;
}
