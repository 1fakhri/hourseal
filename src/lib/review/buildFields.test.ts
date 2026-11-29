import { describe, expect, it } from "vitest";
import { buildReviewFields } from "./buildFields";
import type { ExtractionResult } from "@/lib/ai/schema";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";

const map: TokenMap = new Map([
  ["[UPI-1]", { kind: "UPI", value: "rbi.safecustody@oksbi" }],
  ["[UTR-1]", { kind: "UTR", value: "418297365012" }],
  ["[ACC-1]", { kind: "ACC", value: "50100123456789" }],
]);
const noReceipt: ReceiptFields = {
  amount: null, currency: null, time: null, ref: null, payee: null, payer: null, bank: null, account: null, payeeName: null,
};
const f = (v: string, extra: object = {}) => ({ value: v, ...extra });
const receipt = (over: Partial<ReceiptFields> = {}): ReceiptFields => ({
  ...noReceipt,
  amount: f("49999.00", { bbox: { x0: 1, y0: 2, x1: 3, y1: 4 }, conf: 90 }),
  currency: f("INR"),
  time: f("2026-11-20T21:41:00+05:30"),
  ref: f("418297365012"),
  ...over,
});
const base = (over: Partial<ExtractionResult> = {}): ExtractionResult => ({
  provider: "rules",
  scamType: "digital_arrest",
  tactic: "Fear of arrest",
  timeline: [{ at: "2026-11-20T21:40:00+05:30", actor: "victim", summary: "Paid", sourceIds: ["m12"] }],
  payments: [
    { amount: "50000", currency: "INR", toToken: "[UPI-1]", refToken: "[UTR-1]", sourceIds: ["m12"], at: "2026-11-20T21:40:00+05:30" },
  ],
  suspects: [{ token: "[UPI-1]", kind: "UPI", sourceIds: ["m10"] }],
  narrative: "I paid [UPI-1] the money.",
  ...over,
});
const opts = { tz: "Asia/Kolkata", country: "in" as const };
const get = (fs: ReturnType<typeof buildReviewFields>, key: string) => fs.find((x) => x.key === key)!;

describe("buildReviewFields", () => {
  it("planted mismatch: receipt ₹49,999 vs chat ₹50,000 flagged, linked to the receipt crop", () => {
    const a = get(buildReviewFields(base(), receipt(), map, opts), "payment.amount");
    expect(a.status).toBe("mismatch");
    expect(a.reason).toBe("The receipt says ₹49,999; the chat says ₹50,000");
    expect(a.source).toEqual({ kind: "receipt", fileId: "receipt", bbox: { x0: 1, y0: 2, x1: 3, y1: 4 } });
    expect(a.label).toBe("Amount you paid");
  });
  it("values are detokenized and linked to chat messages", () => {
    const fs = buildReviewFields(base(), receipt(), map, opts);
    const u = get(fs, "suspect.upi");
    expect(u.value).toBe("rbi.safecustody@oksbi");
    expect(u.source).toEqual({ kind: "chat", messageId: "m10" });
    expect(u.status).toBe("ok");
    expect(get(fs, "scam.narrative").value).toBe("I paid rbi.safecustody@oksbi the money.");
    expect(get(fs, "payment.ref").status).toBe("ok");
    expect(get(fs, "payment.time").status).toBe("ok");
  });
  it("numbers start unconfirmed", () => {
    const x = base();
    const fs = buildReviewFields(
      { ...x, suspects: [...x.suspects, { token: "[ACC-1]", kind: "ACC", sourceIds: ["m11"] }] },
      receipt(),
      map,
      opts,
    );
    for (const k of ["payment.amount", "payment.ref", "suspect.upi", "suspect.account"]) {
      expect(get(fs, k).confirmed).toBe(false);
    }
    expect(get(fs, "scam.type").confirmed).toBe(true);
    expect(get(fs, "scam.narrative").confirmed).toBe(true);
  });
  it("missing receipt value is not a mismatch", () => {
    const fs = buildReviewFields(base(), null, map, opts);
    expect(get(fs, "payment.amount").status).toBe("needs-check");
    expect(get(fs, "payment.amount").source).toEqual({ kind: "chat", messageId: "m12" });
  });
  it("lookalike receipt amount is needs-check", () => {
    const fs = buildReviewFields(base(), receipt({ amount: f("49999.00", { lookalike: true }) }), map, opts);
    expect(get(fs, "payment.amount").status).toBe("needs-check");
  });
  it("low OCR confidence is needs-check", () => {
    const fs = buildReviewFields(base(), receipt({ ref: f("418297365012", { conf: 20 }) }), map, opts);
    expect(get(fs, "payment.ref").status).toBe("needs-check");
  });
  it("needsReview suspect is needs-check", () => {
    const fs = buildReviewFields(
      base({ suspects: [{ token: "[UPI-1]", kind: "UPI", sourceIds: ["m10"], needsReview: true }] }),
      receipt(),
      map,
      opts,
    );
    expect(get(fs, "suspect.upi").status).toBe("needs-check");
  });
  it('droppedFields produce a needs-check field noting "not sent to AI"', () => {
    const fs = buildReviewFields(base({ droppedFields: ["ref", "account"] }), receipt(), map, opts);
    const d = get(fs, "receipt.dropped");
    expect(d.status).toBe("needs-check");
    expect(d.reason).toContain("not sent to AI");
  });
  it("receipt time more than 10 minutes from the chat payment is a mismatch", () => {
    const fs = buildReviewFields(base(), receipt({ time: f("2026-11-20T23:30:00+05:30") }), map, opts);
    expect(get(fs, "payment.time").status).toBe("mismatch");
  });
  it("different reference on receipt vs chat is a mismatch; bad UTR length is needs-check", () => {
    expect(get(buildReviewFields(base(), receipt({ ref: f("418297365099") }), map, opts), "payment.ref").status).toBe("mismatch");
    const short = new Map(map).set("[UTR-1]", { kind: "UTR" as const, value: "4182973" });
    expect(get(buildReviewFields(base(), null, short, opts), "payment.ref").status).toBe("needs-check");
  });
  it("unknown Indonesian bank is needs-check and uses Rp in the reason", () => {
    const id = { tz: "Asia/Jakarta", country: "id" as const };
    const fs = buildReviewFields(
      base({ payments: [{ amount: "2000000", currency: "IDR", sourceIds: ["m12"] }] }),
      receipt({ amount: f("2500000"), currency: f("IDR"), bank: f("Bank Nusantara"), time: null, ref: null }),
      map,
      id,
    );
    expect(get(fs, "suspect.bank").status).toBe("needs-check");
    expect(get(fs, "payment.amount").reason).toBe("The receipt says Rp 2.500.000; the chat says Rp 2.000.000");
  });
  it("an unrestorable token is needs-check", () => {
    const fs = buildReviewFields(
      base({ suspects: [{ token: "[UPI-9]", kind: "UPI", sourceIds: ["m10"] }] }),
      receipt(),
      map,
      opts,
    );
    expect(get(fs, "suspect.upi").status).toBe("needs-check");
  });
});
