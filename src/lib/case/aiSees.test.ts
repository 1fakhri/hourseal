import { describe, expect, it } from "vitest";
import { bubbleTime, chatBubbles, receiptValue } from "./aiSees";

const IST = "Asia/Kolkata";
const CHAT = [
  "m1 | 2026-11-05 21:38 +05:30 | [NAME-1]: Sir this is [NAME-2] from Mumbai police",
  "m2 | 2026-11-05 21:41 +05:30 | ~: Messages are end-to-end encrypted.",
  "m3 | 2026-11-05 21:41 +05:30 | [NAME-2]: Pay to [UPI-1]",
  "  then send the UTR",
].join("\n");

describe("chatBubbles", () => {
  it("one bubble per message: sender, text (continuation lines kept), human time", () => {
    const b = chatBubbles(CHAT, IST, false);
    expect(b).toHaveLength(3);
    expect(b[0]).toMatchObject({ id: "m1", sender: "[NAME-1]", system: false, text: "Sir this is [NAME-2] from Mumbai police", time: "5 Nov, 9:38 PM" });
    expect(b[1]).toMatchObject({ system: true, sender: "" });
    expect(b[2].text).toBe("Pay to [UPI-1]\nthen send the UTR");
  });
  it("an empty chat has no bubbles", () => {
    expect(chatBubbles("", IST, false)).toEqual([]);
  });
});

describe("bubbleTime and the date order", () => {
  it("a human time in the case's zone", () => {
    expect(bubbleTime("2026-11-20T21:41+05:30", IST, false)).toBe("20 Nov, 9:41 PM");
  });
  it("until the user answers Day first or Month first, the date is shown as written, marked ambiguous", () => {
    // the chat printed 05/11; read day first by default, so the ISO date is 2026-11-05
    expect(bubbleTime("2026-11-05T21:41+05:30", IST, true)).toBe("05/11 (choose above), 9:41 PM");
    expect(bubbleTime("2026-11-05T21:41+05:30", IST, false)).toBe("5 Nov, 9:41 PM");
  });
  it("never shows an ISO string", () => {
    expect(bubbleTime("2026-11-05T09:05+05:30", IST, false)).not.toMatch(/\d{4}-\d{2}/);
  });
});

describe("receiptValue", () => {
  it("formats amounts in the country's style and times as human times; leaves tokens and the rest alone", () => {
    expect(receiptValue("amount", "49999.00", "in", IST)).toBe("₹49,999");
    expect(receiptValue("amount", "49999.50", "in", IST)).toBe("₹49,999.50");
    expect(receiptValue("amount", "2500000", "id", "Asia/Jakarta")).toBe("Rp 2.500.000");
    expect(receiptValue("time", "2026-11-20T21:41:00+05:30", "in", IST)).toBe("20 Nov 2026, 9:41 PM");
    expect(receiptValue("payee", "[UPI-1]", "in", IST)).toBe("[UPI-1]");
    expect(receiptValue("bank", "HDFC Bank", "in", IST)).toBe("HDFC Bank");
  });
});
