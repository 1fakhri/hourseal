import { describe, expect, it } from "vitest";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { lastFour, maskIds, privateIds } from "./maskIds";

describe("maskIds (mock judging round 3: the report's story shows at most the last 4 digits of a personal ID)", () => {
  it("masks the India sample's partly masked Aadhaar", () => {
    expect(maskIds("The caller said my Aadhaar 4821 XXXX 9034 was linked to a case.")).toBe(
      "The caller said my Aadhaar XXXX XXXX 9034 was linked to a case.",
    );
  });

  it("masks a full Aadhaar next to its keyword, written 4-4-4 or in one run", () => {
    expect(maskIds("Aadhaar 4821 7712 9034")).toBe("Aadhaar XXXX XXXX 9034");
    expect(maskIds("my aadhar no is 482177129034.")).toBe("my aadhar no is XXXXXXXX9034.");
    expect(maskIds("UIDAI: 4821-7712-9034")).toBe("UIDAI: XXXX-XXXX-9034");
  });

  it("masks a value the token map knows as the user's own ID, wherever it is", () => {
    const map: TokenMap = new Map([
      ["[AADHAAR-1]", { kind: "AADHAAR", value: "4821 7712 9034" }],
      ["[UPI-1]", { kind: "UPI", value: "rbi.safecustody@oksbi" }],
    ]);
    expect(privateIds(map)).toEqual(["4821 7712 9034"]);
    expect(maskIds("He read out 482177129034 to me.", privateIds(map))).toBe("He read out XXXXXXXX9034 to me.");
  });

  it("brings other partly masked numbers down to their last 4 (accounts, cards)", () => {
    expect(maskIds("debited from 50100XXXX6375")).toBe("debited from XXXXXXXXX6375");
    expect(maskIds("card 4111 XXXX XXXX 1234")).toBe("card XXXX XXXX XXXX 1234");
    // already only the last 4: unchanged
    expect(maskIds("Kotak a/c XXXX4821")).toBe("Kotak a/c XXXX4821");
    expect(maskIds("card ending **** 1234")).toBe("card ending **** 1234");
  });

  it("masks a full card number or NIK", () => {
    expect(maskIds("my debit card 4111111111111234")).toBe("my debit card XXXXXXXXXXXX1234");
    expect(maskIds("4111 1111 1111 1234 was charged")).toBe("XXXX XXXX XXXX 1234 was charged");
    expect(maskIds("NIK saya 3174012345678901")).toBe("NIK saya XXXXXXXXXXXX8901");
  });

  it("masks a PAN to its last 4", () => {
    expect(maskIds("Your Aadhaar 4821 XXXX 9034 and PAN BNZPM2501F are linked.")).toBe(
      "Your Aadhaar XXXX XXXX 9034 and PAN XXXXXX501F are linked.",
    );
  });

  it("keeps the scammer's details, the reference, amounts, dates and times in full", () => {
    const s =
      "20 Nov 2026, 10:05 PM: I sent ₹50,000 to rbi.safecustody@oksbi, account 50100482916375 (IFSC HDFC0001234), " +
      "UTR 418297365012, after a call from +91 98765 43210. FIR No. MCC/2026/11842. On 2026-11-20 at 21:44.";
    expect(maskIds(s)).toBe(s);
    // a 12-digit reference is never taken for an Aadhaar without the word
    expect(maskIds("Reference 418297365012")).toBe("Reference 418297365012");
    // words with x in them, and "XXX" alone
    expect(maskIds("Box 12 x 3, XXX, xerox 123")).toBe("Box 12 x 3, XXX, xerox 123");
  });

  it("lastFour keeps the layout", () => {
    expect(lastFour("4821 XXXX 9034")).toBe("XXXX XXXX 9034");
    expect(lastFour("123")).toBe("123");
  });
});

describe("the report's story and chronology on the India sample (mock judging round 3)", () => {
  it("restore [AADHAAR-1] as its last 4 only; the scammer's details stay in full", async () => {
    const { india } = await import("./testkit");
    const { applyReview, emptyReviewState, overrideFor } = await import("./model");
    const inputs = india("gemini");
    const aad = [...inputs.map].find(([, e]) => e.kind === "AADHAAR");
    expect(aad?.[1].value).toBe("4821 XXXX 9034");
    const upi = [...inputs.map].find(([, e]) => e.kind === "UPI")!;
    inputs.x = { ...inputs.x, narrative: `A caller said my Aadhaar ${aad![0]} was linked to a case and I paid ${upi[0]}.` };
    const view = applyReview(inputs, emptyReviewState());
    const story = view.fields.find((f) => f.key === "scam.narrative")!.value;
    expect(story).toContain("Aadhaar XXXX XXXX 9034");
    expect(story).not.toContain("4821");
    expect(story).toContain(upi[1].value);
    // the chronology quotes the chat line ("Your Aadhaar 4821 XXXX 9034 is linked to this case")
    const timeline = view.fields.find((f) => f.key === "scam.timeline")!.value;
    expect(timeline).toContain("XXXX XXXX 9034");
    expect(timeline).not.toContain("4821 XXXX");
    // the story as the user edits it is masked the same way
    const f = view.fields.find((x) => x.key === "scam.narrative")!;
    const o = overrideFor(f, "My Aadhaar 4821 7712 9034 was read out to me.", view)!;
    const edited = applyReview(inputs, { ...emptyReviewState(), overrides: [o] });
    expect(edited.fields.find((x) => x.key === "scam.narrative")!.value).toBe("My Aadhaar XXXX XXXX 9034 was read out to me.");
  });
});

describe("maskIds edge cases", () => {
  it("a number right after a word ending in x is still found", () => {
    expect(maskIds("Box 4821 XXXX 9034")).toBe("Box XXXX XXXX 9034");
    expect(maskIds("Aadhaar: 4821 XXXX 9034.")).toBe("Aadhaar: XXXX XXXX 9034.");
  });
  it("the same text twice gives the same answer (cached), and other ids are not mixed up", () => {
    expect(maskIds("He read out 482177129034.", ["4821 7712 9034"])).toBe("He read out XXXXXXXX9034.");
    expect(maskIds("He read out 482177129034.")).toBe("He read out 482177129034.");
    expect(maskIds("He read out 482177129034.", ["4821 7712 9034"])).toBe("He read out XXXXXXXX9034.");
  });
});
