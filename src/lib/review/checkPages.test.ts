// V3 Task 5: Check as one question per page. checkPages turns the beats that exist for a case into its pages, in order
// mismatch, numbers, who; the beat logic itself is untouched (H-1).
import { describe, expect, it } from "vitest";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { buildBeats, checkPages, chooseMismatch } from "./beats";
import { emptyReviewState, type ReviewInputs } from "./model";
import { asModel, chatFx, india, indonesia, ocr } from "./testkit";

/** The India sample chat with a receipt OCR read only partly: no amount, no date (its UTR is read). */
function partialIndia(): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("partial.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  return { x: asModel(rulesExtract(req.body), "rules"), input: req.body, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
}

describe("checkPages: one page per question, in order (ruling R6)", () => {
  it("the India sample: the mismatch, the numbers, then who you paid", () => {
    const beatsWithMismatch = buildBeats(india("rules"), emptyReviewState());
    expect(beatsWithMismatch.mismatches.length).toBeGreaterThan(0);
    expect(checkPages(beatsWithMismatch)).toEqual(["mismatch", "numbers", "who"]);
  });

  it("an answered mismatch keeps its page (Back returns to it)", () => {
    const inputs = india("rules");
    let s = emptyReviewState();
    for (const m of buildBeats(inputs, s).mismatches) s = chooseMismatch(s, m, "receipt");
    const after = buildBeats(inputs, s);
    expect(after.done.mismatch).toBe(true);
    expect(checkPages(after)).toEqual(["mismatch", "numbers", "who"]);
  });

  it("no mismatch (the Indonesia sample): two questions", () => {
    const beatsNoMismatch = buildBeats(indonesia("rules"), emptyReviewState());
    expect(beatsNoMismatch.mismatches).toHaveLength(0);
    expect(checkPages(beatsNoMismatch)).toEqual(["numbers", "who"]);
  });

  it("is pure: the same beats give the same pages, and the beats are not changed", () => {
    const b = buildBeats(india("rules"), emptyReviewState());
    const before = JSON.stringify(b.steps);
    expect(checkPages(b)).toEqual(checkPages(b));
    expect(JSON.stringify(b.steps)).toBe(before);
  });
});

// Review Focus 2: partial reads and several receipts never break the pages.
describe("checkPages on a partial receipt and on two receipts", () => {
  it("a receipt read without its amount or date gives pages; the numbers page has only rows with values", () => {
    const b = buildBeats(partialIndia(), emptyReviewState());
    const pages = checkPages(b);
    expect(pages.length).toBeGreaterThan(0);
    expect(pages).toContain("numbers");
    const shown = b.numbers.filter((r) => r.field.value.trim());
    expect(shown.length).toBeGreaterThan(0);
    for (const r of shown) expect(r.field.value.trim()).not.toBe("");
    // no amount on the receipt: nothing to ring on its side, so no amount mismatch with a receipt value
    expect(b.mismatches.some((m) => m.kind === "amount" && m.receipt.value.trim())).toBe(false);
    expect(shown.some((r) => r.field.key === "payment.amount" && r.field.source.kind === "receipt")).toBe(false);
  });

  it("the Indonesia sample's two receipts give pages without throwing", () => {
    const b = buildBeats(indonesia("gemini"), emptyReviewState());
    expect(() => checkPages(b)).not.toThrow();
    expect(checkPages(b)).toEqual(["numbers", "who"]);
    const files = new Set(b.numbers.map((r) => (r.field.source.kind === "receipt" ? r.field.source.fileId : null)).filter(Boolean));
    expect(files).toEqual(new Set(["r1", "r2"]));
  });
});
