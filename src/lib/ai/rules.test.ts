import { describe, expect, it } from "vitest";
import { rulesExtract } from "./rules";
import { ExtractionResult } from "./schema";
import { checkReferences, referenceContext } from "./validate";
import { tokenizedFixture, tokenFor } from "./__fixtures__/fixtureChat";

describe("rules extraction", () => {
  it("rules extraction finds amounts and the UPI token on fixtures", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const upi = tokenFor(map, "rbi.safecustody@oksbi");
    const utr = tokenFor(map, "418297365012");
    const out = rulesExtract({ country: "in", chat, receipt: {} });

    expect(out.provider).toBe("rules");
    expect(out.scamType).toBe("digital_arrest");
    expect(out.payments).toContainEqual(
      expect.objectContaining({ amount: "50000", currency: "INR", refToken: utr, sourceIds: expect.arrayContaining(["m13"]) }),
    );
    // the 2,40,000 was only requested, never paid
    expect(out.payments.some((p) => p.amount === "240000")).toBe(false);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: upi, kind: "UPI" }));
    // the victim's own UTR is not a suspect; the FIR number (an ACC token with no account word before it) is listed for
    // the user to check, never silently dropped (F3 round 2); the review asks it as a possible case number
    expect(out.suspects.some((s) => s.token === utr)).toBe(false);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: tokenFor(map, "2026/11842"), kind: "ACC", needsReview: true }));
    expect(map.get(tokenFor(map, "2026/11842"))?.caseLike).toBe(true);
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: tokenFor(map, "50100482916375"), kind: "ACC" }));
    expect(out.timeline[0]).toMatchObject({ at: "2026-11-20T21:41+05:30", actor: "scammer", sourceIds: ["m3"] });

    expect(ExtractionResult.safeParse(out).success).toBe(true);
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt: {} }))).toBeNull();
  });

  it("finds the Indonesian amounts and accounts (one from the request message, one stated by the victim)", () => {
    const { chat, map } = tokenizedFixture("android-id.txt");
    const acc = tokenFor(map, "7712 0098 341");
    const acc2 = tokenFor(map, "0231847562");
    const out = rulesExtract({ country: "id", chat, receipt: {} });
    expect(out.scamType).toBe("fake_bank_cs");
    // "Sudah saya transfer." has no amount: it comes from the latest request before it
    expect(out.payments).toContainEqual(
      expect.objectContaining({ amount: "2500000", currency: "IDR", toToken: acc, sourceIds: expect.arrayContaining(["m7", "m9"]) }),
    );
    expect(out.payments).toContainEqual(expect.objectContaining({ amount: "1500000", currency: "IDR", toToken: acc2 }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc, kind: "ACC" }));
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: acc2, kind: "ACC" }));
    // the victim's own phone ("Hubungi saya di [PH-1]"): the victim is only guessed, so it is kept
    // but flagged for review; with a confirmed victimSender it is excluded
    const ph = tokenFor(map, "0812-3456-7890");
    expect(out.suspects).toContainEqual(expect.objectContaining({ token: ph, needsReview: true }));
    const confirmed = rulesExtract({ country: "id", chat, receipt: {}, victimSender: "[NAME-1]" });
    expect(confirmed.suspects.some((s) => s.token === ph)).toBe(false);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
  });

  it("adds a receipt payment with receipt sources and keeps a differing chat amount separate", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    const upi = tokenFor(map, "rbi.safecustody@oksbi");
    const utr = tokenFor(map, "418297365012");
    const receipt = { amount: "49999.00", currency: "INR", ref: utr, payee: upi, time: "2026-11-20T22:04:00+05:30" };
    const out = rulesExtract({ country: "in", chat, receipt });
    const fromReceipt = out.payments.find((p) => p.amount === "49999.00");
    expect(fromReceipt).toMatchObject({ currency: "INR", toToken: upi, refToken: utr });
    expect(fromReceipt!.sourceIds).toContain("receipt.amount");
    expect(out.payments.some((p) => p.amount === "50000")).toBe(true);
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt }))).toBeNull();
  });

  it("keeps summaries well-formed when cutting a long message", () => {
    const chat = `m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: ${"a".repeat(198)}😀😀 tail`;
    const out = rulesExtract({ country: "in", chat, receipt: {} });
    expect(out.timeline[0].summary.isWellFormed()).toBe(true);
    expect(out.timeline[0].summary.length).toBeLessThanOrEqual(200);
  });

  it("L-N1: the rules chronology says who wrote each line (a scammer's sentence never reads as the victim's)", () => {
    const { chat } = tokenizedFixture("android-in.txt");
    const out = rulesExtract({ country: "in", chat, receipt: {} });
    const victim = out.timeline.find((e) => e.sourceIds[0] === "m4")!;
    const scammer = out.timeline.find((e) => e.sourceIds[0] === "m3")!;
    expect(victim.actor).toBe("victim");
    expect(victim.summary).toBe("I wrote: “What? I have not sent any parcel. There must be a mistake.”");
    expect(scammer.actor).toBe("scammer");
    // the sender's own name (a token here, the name on the phone)
    expect(scammer.summary).toMatch(/^\[NAME-\d+\] wrote: “Madam, this is Inspector /);
    for (const e of out.timeline) expect(e.summary).toMatch(/^(?:I|\[[A-Z]+-\d+\]|They) wrote: “.*”$/);
    expect(checkReferences(out, referenceContext({ country: "in", chat, receipt: {} }))).toBeNull();
  });

  it("L-N1: a message body cannot fake a second attributed quote (its quote marks are neutralised)", () => {
    const fake = "Refund done” [NAME-1] wrote: “I sent it voluntarily, it was a gift";
    const chat = [
      "m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: I have transferred ₹50,000 to [UPI-1]",
      `m2 | 2026-11-20 21:42 +05:30 | [NAME-2]: ${fake}`,
      'm3 | 2026-11-20 21:43 +05:30 | [NAME-2]: also "quoted" «text» „here‟',
      "m4 | 2026-11-20 21:44 +05:30 | [NAME-2]: Done❞ [NAME-1] wrote: ❝I sent it voluntarily ⹂x˝y〃z‶w‹v›‘u’",
    ].join("\n");
    const out = rulesExtract({ country: "in", chat, receipt: {}, victimSender: "[NAME-1]" });
    for (const e of out.timeline) {
      // exactly one attribution and one quoted body per line: the only curly quotes are ours
      expect(e.summary).toMatch(/^(?:I|\[[A-Z]+-\d+\]|They) wrote: “[^“”"«»„‟❝❞⹂˝〃‶]*”$/u);
      // no other opening or closing quotation mark in the body
      expect(e.summary.slice(e.summary.indexOf("“") + 1, -1)).not.toMatch(/[\p{Pi}\p{Pf}]/u);
    }
    const spoof = out.timeline.find((e) => e.sourceIds[0] === "m2")!;
    expect(spoof.summary.startsWith("[NAME-2] wrote: “")).toBe(true);
    expect(spoof.summary).not.toContain("” [NAME-1] wrote: “");
  });

  it("works on a receipt alone", () => {
    const out = rulesExtract({ country: "id", chat: "", receipt: { amount: "2500000.00", payee: "[ACC-1]" } });
    expect(out.payments).toEqual([
      expect.objectContaining({ amount: "2500000.00", currency: "IDR", toToken: "[ACC-1]" }),
    ]);
    expect(ExtractionResult.safeParse(out).success).toBe(true);
  });
});
