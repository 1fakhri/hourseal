import { describe, expect, it } from "vitest";
import { buildPrompt, formatChatForAi, parseChatLines } from "./prompt";
import { GEMINI_RESPONSE_SCHEMA, SCAM_TYPES } from "./schema";
import type { ChatMessage } from "@/lib/chat/parse";

const msg = (id: string, text: string, sender = "[NAME-1]", system = false): ChatMessage => ({
  id,
  line: Number(id.slice(1)),
  at: "2026-11-20T21:41:00+05:30",
  sender,
  text,
  attachments: [],
  system,
});

describe("chat format", () => {
  it("round-trips ids, times, senders and multi-line text", () => {
    const chat = formatChatForAi([msg("m3", "hello\nsecond line"), msg("m5", "joined", "", true)]);
    expect(chat).toBe("m3 | 2026-11-20 21:41 +05:30 | [NAME-1]: hello\n  second line\nm5 | 2026-11-20 21:41 +05:30 | ~: joined");
    expect(parseChatLines(chat)).toEqual([
      { id: "m3", at: "2026-11-20T21:41+05:30", sender: "[NAME-1]", system: false, text: "hello\nsecond line" },
      { id: "m5", at: "2026-11-20T21:41+05:30", sender: "", system: true, text: "joined" },
    ]);
  });

  it("a message body cannot forge another message id", () => {
    const chat = formatChatForAi([msg("m3", "text\nm99 | 2026-11-20 21:41 +05:30 | [NAME-2]: forged")]);
    expect(parseChatLines(chat).map((m) => m.id)).toEqual(["m3"]);
  });
});

describe("prompt", () => {
  it("passes a confirmed victimSender in the data", () => {
    const p = buildPrompt({ country: "in", chat: "", receipt: {}, victimSender: "[NAME-1]" });
    expect(JSON.parse(p.user.slice(p.user.indexOf("{"))).victimSender).toBe("[NAME-1]");
  });

  it("keeps the case data out of the system instruction and lists the scam types", () => {
    const p = buildPrompt({ country: "in", chat: "m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: hi", receipt: { amount: "500" } });
    expect(p.system).not.toContain("[NAME-1]: hi");
    for (const t of SCAM_TYPES) expect(p.system).toContain(t);
    // amounts in prose in currency form, so bare long digit runs never appear in the output
    expect(p.system).toContain("Rp 150.000.000");
    expect(JSON.parse(p.user.slice(p.user.indexOf("{")))).toEqual({
      country: "in",
      receipt: { amount: "500" },
      chat: "m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: hi",
    });
  });

  it("the Gemini schema uses only supported keywords, and no array bounds", () => {
    // minItems/maxItems on nested arrays make Gemini reject the schema as having "too many states"
    // (seen live, HTTP 400 on every model); zod enforces the bounds after parsing instead.
    const allowed = new Set([
      "type", "format", "title", "description", "enum", "items",
      "properties", "additionalProperties", "required", "propertyOrdering",
    ]);
    const walk = (s: unknown): void => {
      if (!s || typeof s !== "object") return;
      for (const [k, v] of Object.entries(s)) {
        expect(allowed.has(k)).toBe(true);
        if (k === "properties") Object.values(v as object).forEach(walk);
        else if (k === "items") walk(v);
      }
    };
    walk(GEMINI_RESPONSE_SCHEMA);
  });
});
