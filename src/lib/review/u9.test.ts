// U9 item 3 (mock-judge round 1, fix item 4): a phantom duplicate payment on the Indonesia demo. The model reported
// the first transfer twice; the second copy, with the receipt's amount and reference, became a row "Only the AI found
// this payment. Is it one of yours?" (shot 10-mobile-id-check.png). A row only the AI reported that is the same payment
// as a receipt's row (the receipt's reference, 6 digits or more, from its cited messages or its own reference token,
// and the receipt's amount) is folded away. It never pairs with, merges into or overwrites the receipt's row (security
// review gate 2, H-1): that row's fields are the same with or without it. Any other AI-only row is still asked about.
import { describe, expect, it } from "vitest";
import type { ExtractionResult } from "@/lib/ai/schema";
import { digitsOf } from "@/lib/privacy/detect";
import { AI_ONLY_REASON, type ReviewField } from "./buildFields";
import { applyReview, emptyReviewState, type ReviewInputs } from "./model";
import { chatFx, indonesia } from "./testkit";

type Payment = ExtractionResult["payments"][number];

const transfers = (fs: ReviewField[]) => new Set(fs.filter((f) => f.key.startsWith("payment.")).map((f) => f.payIdx)).size;
const aiOnly = (fs: ReviewField[]) => fs.filter((f) => f.key === "payment.amount" && f.reason === AI_ONLY_REASON);
const msgId = (i: ReviewInputs, text: string) => i.opts.messages!.find((m) => m.text.includes(text))!.id;
/** the token the request gave a reference value (the receipt's own reference is sent as one) */
const tokenOf = (i: ReviewInputs, digits: string) => [...i.map].find(([, e]) => digitsOf(e.value) === digits)?.[0];

/** The Indonesia demo as a model's result, with one more payment the model reported (`extra`, built from the inputs). */
function withModelPayment(extra: (i: ReviewInputs, r1: { amount: string; ref: string; time: string }) => Payment, chat?: string) {
  const i = indonesia("gemini", chat);
  const f = i.receipts[0].fields;
  const r1 = { amount: f.amount!.value, ref: digitsOf(f.ref!.value), time: f.time!.value };
  return { i, r1, inputs: { ...i, x: { ...i.x, payments: [...i.x.payments, extra(i, r1)] } } };
}
/** the payment fields a receipt backs, as the view shows them */
const receiptRows = (fs: ReviewField[]) => fs.filter((f) => f.key.startsWith("payment.") && f.source.kind === "receipt");

describe("U9 item 3: an AI-only copy of a receipt's payment is folded away", () => {
  it("baseline: the demo has 2 transfers, each backed by its receipt, none asked as AI-only", () => {
    const v = applyReview(indonesia("gemini"), emptyReviewState());
    expect(transfers(v.fields)).toBe(2);
    expect(aiOnly(v.fields)).toEqual([]);
  });

  it("same reference (its own reference token resolves to the receipt's) and same amount: 2 transfers, not 3", () => {
    const { i, inputs } = withModelPayment((i, r1) => ({
      amount: r1.amount,
      currency: "IDR",
      at: r1.time,
      toToken: "[ACC-1]",
      refToken: tokenOf(i, r1.ref)!,
      sourceIds: [msgId(i, "Sudah saya transfer."), "receipt.ref"],
    }));
    expect(tokenOf(i, digitsOf(i.receipts[0].fields.ref!.value))).toBeDefined();
    const v = applyReview(inputs, emptyReviewState());
    expect(transfers(v.fields)).toBe(2);
    expect(aiOnly(v.fields)).toEqual([]);
    // folding never changes or hides a check on the receipt's row: its fields are exactly those without the copy
    const without = applyReview(i, emptyReviewState());
    expect(receiptRows(v.fields)).toEqual(receiptRows(without.fields));
    // and nothing waits on it: the same questions are open as without the copy
    expect([...v.payKeys.values()].filter((k) => k.startsWith("ai@"))).toEqual([]);
    expect(v.fields.filter((f) => f.undecided).map((f) => f.id)).toEqual(without.fields.filter((f) => f.undecided).map((f) => f.id));
  });

  it("same reference stated in the message it cites, and same amount: folded too", () => {
    const base = chatFx("android-id.txt");
    const ref = digitsOf(indonesia("gemini").receipts[0].fields.ref!.value);
    const chat = `${base.trimEnd()}\n21/11/2026 08.12 - Dewi Lestari: Nomor referensi transfer pertama ${ref}.\n`;
    const { i, inputs } = withModelPayment((i, r1) => ({ amount: r1.amount, currency: "IDR", sourceIds: [msgId(i, "Nomor referensi transfer pertama")] }), chat);
    // without the fold this copy is asked about
    expect(transfers(applyReview(i, emptyReviewState()).fields)).toBe(2);
    const v = applyReview(inputs, emptyReviewState());
    expect(transfers(v.fields)).toBe(2);
    expect(aiOnly(v.fields)).toEqual([]);
  });

  it("same amount only (no shared reference): still asked about", () => {
    const { inputs } = withModelPayment((i, r1) => ({ amount: r1.amount, currency: "IDR", at: r1.time, sourceIds: [msgId(i, "Sudah saya transfer.")] }));
    const v = applyReview(inputs, emptyReviewState());
    expect(transfers(v.fields)).toBe(3);
    expect(aiOnly(v.fields)).toHaveLength(1);
  });

  it("same amount, another reference: still asked about", () => {
    const { i, inputs } = withModelPayment((i, r1) => {
      // a reference that is not the receipt's: one digit changed
      const other = r1.ref.slice(0, -1) + String((Number(r1.ref.at(-1)) + 1) % 10);
      i.map.set("[REF-9]", { kind: "REF", value: other });
      return { amount: r1.amount, currency: "IDR", at: r1.time, refToken: "[REF-9]", sourceIds: [msgId(i, "Sudah saya transfer.")] };
    });
    expect(i.map.has("[REF-9]")).toBe(true);
    const v = applyReview(inputs, emptyReviewState());
    expect(transfers(v.fields)).toBe(3);
    expect(aiOnly(v.fields)).toHaveLength(1);
  });

  it("the receipt's reference but another amount: still asked about", () => {
    const { inputs } = withModelPayment((i, r1) => ({
      amount: String(Number(r1.amount) + 100000),
      currency: "IDR",
      refToken: tokenOf(i, r1.ref)!,
      sourceIds: [msgId(i, "Sudah saya transfer.")],
    }));
    const v = applyReview(inputs, emptyReviewState());
    expect(transfers(v.fields)).toBe(3);
    expect(aiOnly(v.fields)).toHaveLength(1);
  });
});
