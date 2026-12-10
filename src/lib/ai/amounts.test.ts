import { describe, expect, it } from "vitest";
import { formatAmountsInText } from "./amounts";
import { sanitizeModelOutput } from "./sanitize";

describe("formatAmountsInText: one format per currency, value never changed (U7 N3)", () => {
  it.each([
    ["I paid Rs 2,40,000 to [UPI-2].", "I paid ₹2,40,000 to [UPI-2]."],
    ["I paid Rs 1,500,000 and Rs 12,34,567.", "I paid ₹15,00,000 and ₹12,34,567."],
    ["I paid Rs. 240000 to [UPI-2].", "I paid ₹2,40,000 to [UPI-2]."],
    ["I paid ₹49,999.00 to [UPI-1].", "I paid ₹49,999 to [UPI-1]."],
    ["I paid INR 50000 and ₹ 1,500.50 more.", "I paid ₹50,000 and ₹1,500.50 more."],
    ["First ₹49,999.00, then Rs 2,40,000.", "First ₹49,999, then ₹2,40,000."],
    ["Saya mentransfer Rp12.500.000 ke [ACC-1].", "Saya mentransfer Rp 12.500.000 ke [ACC-1]."],
    ["Saya mentransfer Rp 150000000 dan IDR 2.500.000.", "Saya mentransfer Rp 150.000.000 dan Rp 2.500.000."],
  ])("%s", (input, expected) => {
    expect(formatAmountsInText(input)).toBe(expected);
  });

  it("leaves everything that is not an amount, and ambiguous Rp decimals, untouched", () => {
    for (const s of [
      "UTR [REF-1] at 21:41 on 2026-11-20, FIR [CASE-1].",
      "The Rsvp came from Rsmith.",
      "Saya mentransfer Rp 12.500.000,50 ke [ACC-1].",
      "I paid ₹ to nobody.",
      "I called 1930 twice.",
      "I paid Rs 5000,6000 in two parts.",
      "I paid Rs 1,2 only.",
      "I paid ₹12,34 only.",
    ]) expect(formatAmountsInText(s)).toBe(s);
  });

  it("is idempotent", () => {
    const once = formatAmountsInText("Rs 2,40,000 and ₹49,999.00 and Rp12.500.000");
    expect(formatAmountsInText(once)).toBe(once);
  });

  it("sanitizeModelOutput formats tactic, narrative and timeline summaries in ai mode only", () => {
    const out = {
      tactic: "Demanded Rs 2,40,000.",
      narrative: "I sent ₹49,999.00 then Rs 2,40,000.",
      timeline: [{ at: "2026-11-20T21:41+05:30", actor: "scammer", summary: "Asked for Rs 2,40,000.", sourceIds: ["m1"] }],
    } as unknown as Parameters<typeof sanitizeModelOutput>[0];
    const ai = sanitizeModelOutput(out, "ai");
    expect(ai.tactic).toBe("Demanded ₹2,40,000.");
    expect(ai.narrative).toBe("I sent ₹49,999 then ₹2,40,000.");
    expect(ai.timeline[0].summary).toBe("Asked for ₹2,40,000.");
    expect(sanitizeModelOutput(out, "quote").narrative).toBe(out.narrative);
  });
});
