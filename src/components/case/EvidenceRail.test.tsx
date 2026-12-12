import { describe, expect, it } from "vitest";
import type { ChatSlot } from "@/lib/case/data";
import type { ChatMessage } from "@/lib/chat/parse";
import { isIdentifier } from "./FormSteps";
import { railChatLine, tsaShort } from "./EvidenceRail";

const msg = (id: string, sender: string, at: string, text: string): ChatMessage => ({ id, line: 1, at, sender, text, attachments: [], system: false });
const chat = (messages: ChatMessage[], victim?: string): ChatSlot => ({
  fileId: "f",
  messages,
  senders: [...new Set(messages.map((m) => m.sender))],
  dateOrder: "dmy",
  ambiguous: false,
  orderChosen: true,
  victim,
  mediaCount: 0,
});

describe("railChatLine (the rail's chat line, taste-7 ruling 1)", () => {
  const ms = [
    msg("m1", "Scammer", "2026-12-12T18:00:00+05:30", "Pay Rs. 50,000 now to verify your account."),
    msg("m2", "Meera", "2026-12-12T18:15:00+05:30", "I have transferred ₹50,000 just now."),
  ];

  it("never reads the chat before the victim is chosen (H-1)", () => {
    expect(railChatLine(chat(ms), "2026-12-12T18:14:00+05:30")).toBeNull();
  });

  it("the victim's own line with an amount, nearest the payment, and the amount to ring", () => {
    const line = railChatLine(chat(ms, "Meera"), "2026-12-12T18:14:00+05:30")!;
    expect(line.msg.id).toBe("m2");
    expect(line.amount).toBe("₹50,000");
    expect(line.mine).toBe(true);
    expect(line.other).toBe("Scammer");
  });

  it("two transfers: the line naming the receipt's amount, never the other transfer's", () => {
    const id = [
      msg("m1", "Budi", "2026-12-12T19:53:00+07:00", "Sudah saya transfer Rp 2.500.000."),
      msg("m2", "Budi", "2026-12-12T20:00:00+07:00", "Sudah saya transfer lagi Rp 1.500.000 ke BCA."),
    ];
    expect(railChatLine(chat(id, "Budi"), "2026-12-12T20:00:00+07:00", "2500000")!.msg.id).toBe("m1");
    // no line names it: the nearest one
    expect(railChatLine(chat(id, "Budi"), "2026-12-12T20:00:00+07:00", "999")!.msg.id).toBe("m2");
  });
});

describe("tsaShort", () => {
  it("names the authority in one word", () => {
    expect(tsaShort("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1")).toBe("DigiCert");
    expect(tsaShort("FreeTSA.org TSA")).toBe("FreeTSA");
  });
});

describe("isIdentifier (one mono rule, taste-7 ruling 3)", () => {
  it("sets numbers grouped by spaces in mono, never a sentence or an amount", () => {
    expect(isIdentifier("+91 54019 27386")).toBe(true);
    expect(isIdentifier("7712 0100 9834 105")).toBe(true);
    expect(isIdentifier("418297365012")).toBe(true);
    expect(isIdentifier("secure.helpdesk.mh@okaxis")).toBe(true);
    expect(isIdentifier("12 Des 2026, 19.53 WIB")).toBe(false);
    expect(isIdentifier("I paid 50000 to them on the call")).toBe(false);
  });
});
