// Test helper: a fixture WhatsApp export, parsed, formatted for the AI and tokenized, exactly as the
// client prepares it. Used by unit tests and the manual live smoke run.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { tokenize, type TokenMap } from "@/lib/privacy/tokenize";
import { formatChatForAi } from "@/lib/ai/prompt";

export function tokenizedFixture(
  name: "android-in.txt" | "android-id.txt",
  tz = name === "android-in.txt" ? "Asia/Kolkata" : "Asia/Jakarta",
): { chat: string; map: TokenMap } {
  const raw = readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", name), "utf8");
  const parsed = parseWhatsAppExport(raw, { tz });
  const { text, map } = tokenize(formatChatForAi(parsed.messages), { names: parsed.senders });
  return { chat: text, map };
}

/** The token whose raw value is `raw` (throws if absent). */
export function tokenFor(map: TokenMap, raw: string): string {
  for (const [token, v] of map) if (v.value === raw) return token;
  throw new Error("no token for fixture value");
}
