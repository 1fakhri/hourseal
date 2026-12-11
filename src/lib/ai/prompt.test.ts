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

// U6 item 9: the Indonesia demo's Kronologi began "Saya menghubungi pihak bank …" (Gemini's wording): she wrote to the
// scammer's chat, which posed as the bank's customer service. The rules chronology quotes the chat ("Saya menulis: “…”"),
// so the line came from the model: the prompt now says who the other party is.
describe("prompt: the other party is the one posing as an institution, never the institution", () => {
  const { system } = buildPrompt({ country: "id", chat: "", receipt: {} });
  it("an actor of every message from the other party is scammer, whatever they claim to be", () => {
    expect(system).toMatch(/actor: .*scammer for every message from the other party in the chat, whatever bank, police or office they claim to be/);
    expect(system).toMatch(/bank only for the victim's own real bank/);
  });
  it("summaries and the narrative name them as the one who claimed to be from it, in both languages", () => {
    expect(system).toContain("never write as if the victim dealt with the real institution");
    expect(system).toContain('"the man who said he was from the cyber police"');
    expect(system).toContain('"pihak yang mengaku dari customer service bank"');
    // examples only: no case data in the instructions
    expect(system).not.toMatch(/Nusantara|Mumbai|Rathore/);
    expect(system).toMatch(/never "pihak bank", "the bank" or "the police"/);
  });
});

// U7 N3: the India story said the inspector "contacted me on WhatsApp" when the chat shows a WhatsApp video call, and
// mixed "₹49,999.00" with "Rs 2,40,000" (the prompt's own example listed both forms).
describe("prompt: how contact happened, and one amount format per currency", () => {
  const { system } = buildPrompt({ country: "in", chat: "", receipt: {} });
  it("asks for the contact as the chat shows it, on which app, without inventing a medium", () => {
    expect(system).toMatch(/how .*contact.* (happened|began).* as the chat shows/i);
    expect(system).toMatch(/video call/);
    expect(system).toMatch(/never .*(invent|add).* (medium|channel)/i);
  });
  it("uses one amount format per currency, matching the app display", () => {
    expect(system).toContain('"₹50,000"');
    expect(system).toContain('"Rp 150.000.000"');
    expect(system).not.toContain("Rs 2,40,000");
    expect(system).toMatch(/one (consistent )?format per currency/i);
    expect(system).toMatch(/no decimals?|never.*\.00/i);
    expect(system).toMatch(/never .*Rs/);
  });
  it("keeps the examples generic", () => {
    expect(system).not.toMatch(/Rathore|Mumbai|Meera|49,999/);
  });
});

// U8 item 2 (mock-judge round 1): the India story said the money went "using account 50100482916375", an account the
// scammer only asked for in the chat; the receipt shows the payment went to a UPI ID. Code flags it too (storyCheck.ts).
describe("prompt: where the money went is the receipt's payee", () => {
  const { system } = buildPrompt({ country: "in", chat: "", receipt: {} });
  it("the receipt's payee is the destination; other chat identifiers are only what the scammer asked for", () => {
    expect(system).toMatch(/DESTINATION: .*where the victim's money went is the receipt's payee/i);
    expect(system).toMatch(/other UPI IDs, accounts or phone numbers in the chat are only what the scammer asked for/i);
    expect(system).toMatch(/describe them that way/i);
  });
  it("gives generic examples in both languages", () => {
    expect(system).toContain('"I paid ₹10,000 to [UPI-2]"');
    expect(system).toContain('"he asked me to send money to [ACC-1]"');
    expect(system).toContain('"Pelaku meminta saya mentransfer ke rekening [ACC-1]"');
    expect(system).not.toMatch(/okaxis|50100482916375|Rathore|Meera/);
  });
});
