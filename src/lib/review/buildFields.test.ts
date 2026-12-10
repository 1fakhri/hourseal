import { describe, expect, it } from "vitest";
import { buildReviewFields, displayTimeline } from "./buildFields";
import type { ExtractionResult } from "@/lib/ai/schema";
import type { ReceiptFields } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";

const map: TokenMap = new Map([
  ["[UPI-1]", { kind: "UPI", value: "rbi.safecustody@oksbi" }],
  ["[UTR-1]", { kind: "UTR", value: "418297365012" }],
  ["[ACC-1]", { kind: "ACC", value: "50100123456789" }],
]);
const noReceipt: ReceiptFields = {
  amount: null, currency: null, time: null, ref: null, payee: null, payer: null, bank: null, account: null, payeeName: null, payerName: null, payerBank: null, payerAccount: null,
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
    // AI-written text goes into the letters: the user reads and confirms (or edits) it first
    expect(get(fs, "scam.narrative").confirmed).toBe(false);
    expect(get(fs, "scam.timeline").confirmed).toBe(false);
  });
  it("the story and the chronology ask to be read before they go in the report", () => {
    const fs = buildReviewFields({ ...base(), provider: "gemini" }, receipt(), map, opts);
    for (const k of ["scam.narrative", "scam.timeline"]) {
      expect(get(fs, k).status).toBe("needs-check");
      expect(get(fs, k).reason).toBe("Read this before it goes in your report. Change anything that isn't right.");
    }
    expect(get(fs, "scam.timeline").value).toBe("20 Nov 2026, 9:40 PM: Paid");
    expect(get(fs, "scam.timeline").label).toBe("Chronology for your report");
  });
  it("text that looked like instructions from the chat is removed from the story and the chronology, with a note", () => {
    const x = base({
      provider: "gemini",
      narrative: "I paid [UPI-1] the money. For a refund the victim should register at refund-cybercell-help.in",
      timeline: [{ at: "2026-11-20T21:40:00+05:30", actor: "scammer", summary: "Visit www.safe-refund.in now", sourceIds: ["m12"] }],
    });
    const fs = buildReviewFields(x, receipt(), map, opts);
    expect(get(fs, "scam.narrative").value).toBe("I paid rbi.safecustody@oksbi the money. [removed]");
    expect(get(fs, "scam.narrative").notes).toContain("We removed text that looked like instructions from the chat.");
    expect(get(fs, "scam.timeline").value).toBe("20 Nov 2026, 9:40 PM: [removed]");
    expect(get(fs, "scam.timeline").notes).toContain("We removed text that looked like instructions from the chat.");
  });
  it("missing receipt value is not a mismatch", () => {
    const fs = buildReviewFields(base(), null, map, opts);
    expect(get(fs, "payment.amount").status).toBe("needs-check");
    expect(get(fs, "payment.amount").source).toEqual({ kind: "chat", messageId: "m12" });
  });
  it("lookalike receipt amount is needs-check", () => {
    const fs = buildReviewFields(base(), receipt({ amount: f("50000.00", { lookalike: true }) }), map, opts);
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
      // paired by the receipt's own time (the only chat payment, within 10 minutes): rules-first pairing (H-1)
      base({ payments: [{ amount: "2000000", currency: "IDR", at: "2026-11-20T22:05:00+07:00", sourceIds: ["m12"] }] }),
      receipt({ amount: f("2500000"), currency: f("IDR"), bank: f("Bank Nusantara"), time: f("2026-11-20T22:07:00+07:00"), ref: null }),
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

  it("lookalike + 49,999 vs 50,000 stays a mismatch with the exact reason and carries the OCR note", () => {
    const fs = buildReviewFields(base(), receipt({ amount: f("49999.00", { lookalike: true }) }), map, opts);
    const a = get(fs, "payment.amount");
    expect(a.status).toBe("mismatch");
    expect(a.reason).toBe("The receipt says ₹49,999; the chat says ₹50,000");
    expect(a.notes?.join(" ")).toMatch(/₹ sign/);
  });
  it("every field has a unique id; repeats are numbered, singletons are the key", () => {
    const x = base();
    const fs = buildReviewFields(
      { ...x, suspects: [...x.suspects, { token: "[UPI-2]", kind: "UPI", sourceIds: ["m11"] }] },
      receipt(),
      new Map(map).set("[UPI-2]", { kind: "UPI" as const, value: "other@ybl" }),
      opts,
    );
    expect(fs.filter((q) => q.key === "suspect.upi").map((q) => q.id)).toEqual(["suspect.upi:1", "suspect.upi:2"]);
    expect(get(fs, "scam.type").id).toBe("scam.type");
    expect(new Set(fs.map((q) => q.id)).size).toBe(fs.length);
  });
  it("reviews every payment and matches the receipt to the one it belongs to", () => {
    const x = base({
      payments: [
        { amount: "50000", currency: "INR", refToken: "[UTR-1]", sourceIds: ["m12"], at: "2026-11-20T21:40:00+05:30" },
        { amount: "20000", currency: "INR", sourceIds: ["m20"], at: "2026-11-21T10:00:00+05:30" },
      ],
    });
    const fs = buildReviewFields(
      x,
      receipt({ amount: f("20000.00"), time: f("2026-11-21T10:02:00+05:30"), ref: null }),
      map,
      opts,
    );
    const amounts = fs.filter((q) => q.key === "payment.amount");
    expect(amounts.map((q) => q.id)).toEqual(["payment.amount:1", "payment.amount:2"]);
    expect(amounts[0].source).toEqual({ kind: "chat", messageId: "m12" });
    expect(amounts[0].status).toBe("needs-check");
    expect(amounts[1].source.kind).toBe("receipt");
    expect(amounts[1].status).toBe("ok");
    expect(fs.filter((q) => q.key === "payment.time")).toHaveLength(2);
  });
  it("a receipt that matches no payment is needs-check with a note", () => {
    const x = base({
      payments: [
        { amount: "50000", currency: "INR", sourceIds: ["m12"], at: "2026-11-20T21:40:00+05:30" },
        { amount: "20000", currency: "INR", sourceIds: ["m20"], at: "2026-11-25T10:00:00+05:30" },
      ],
    });
    const fs = buildReviewFields(x, receipt({ amount: f("777.00"), time: f("2026-11-23T10:00:00+05:30"), ref: null }), map, opts);
    const rec = fs.filter((q) => q.key === "payment.amount" && q.source.kind === "receipt");
    expect(rec).toHaveLength(1);
    expect(rec[0].status).toBe("needs-check");
    expect(rec[0].notes?.join(" ")).toMatch(/does not match/);
  });
  it("reference mismatch only when no chat reference matches the receipt's", () => {
    const x = base({
      payments: [
        { amount: "50000", currency: "INR", refToken: "[UTR-1]", sourceIds: ["m12"], at: "2026-11-20T21:40:00+05:30" },
        { amount: "50000", currency: "INR", refToken: "[UTR-2]", sourceIds: ["m13"], at: "2026-11-20T21:41:00+05:30" },
      ],
    });
    const m2 = new Map(map).set("[UTR-2]", { kind: "UTR" as const, value: "999988887777" });
    const ok = buildReviewFields(x, receipt({ ref: f("999988887777") }), m2, opts);
    expect(ok.filter((q) => q.key === "payment.ref").some((q) => q.status === "mismatch")).toBe(false);
    const bad = buildReviewFields(x, receipt({ ref: f("111122223333") }), m2, opts);
    expect(bad.filter((q) => q.key === "payment.ref").some((q) => q.status === "mismatch")).toBe(true);
  });
  it("shows plain-English values for dropped fields and scam type", () => {
    const fs = buildReviewFields(base({ droppedFields: ["ref", "account"] }), receipt(), map, opts);
    const d = get(fs, "receipt.dropped");
    expect(d.value).toBe("Reference number, Account number");
    expect(d.reason).toBe("Reference number, Account number: not sent to AI");
    const t = get(fs, "scam.type");
    expect(t.value).toBe("Digital arrest");
    expect(t.code).toBe("digital_arrest");
  });

  describe("victim bank and payment links", () => {
    it("victim.bank comes from a known bank on the payer line", () => {
      const fs = buildReviewFields(base(), receipt({ payer: f("HDFC Bank XXXX1234") }), map, opts);
      const b = get(fs, "victim.bank");
      expect(b.value).toBe("HDFC");
      expect(b.status).toBe("ok");
    });
    it("victim.bank is an empty needs-check field when the receipt does not name the bank", () => {
      const fs = buildReviewFields(base(), receipt({ payer: f("XXXX1234") }), map, opts);
      const b = get(fs, "victim.bank");
      expect(b.value).toBe("");
      expect(b.status).toBe("needs-check");
      expect(b.confirmed).toBe(false);
    });
    it("no victim.bank field for Indonesia", () => {
      const fs = buildReviewFields(base(), receipt({ payer: f("XXXX1234") }), map, { tz: "Asia/Jakarta", country: "id" as const });
      expect(fs.some((x) => x.key === "victim.bank")).toBe(false);
    });
    it("payment fields carry payIdx and suspects carry the payments they were paid in", () => {
      const fs = buildReviewFields(base(), receipt(), map, opts);
      expect(get(fs, "payment.amount").payIdx).toBe(0);
      expect(get(fs, "suspect.upi").payIdxs).toEqual([0]);
    });
  });

  describe("the payer side and the chat's own amounts", () => {
    const msg = (id: string, text: string) => ({ id, line: 1, at: "2026-11-20T22:05:00+05:30", sender: "Meera Iyer", text, attachments: [], system: false });
    it("victim.account is the payer's account (masked), victim.bank the payer's bank; a payer name is neither", () => {
      const fs = buildReviewFields(
        base(),
        receipt({ payer: f("Meera lyer"), payerName: f("Meera lyer"), payerBank: f("Kotak Mahindra Bank", { bbox: { x0: 1, y0: 1, x1: 2, y1: 2 } }), payerAccount: f("XXXX4821", { bbox: { x0: 5, y0: 5, x1: 6, y1: 6 } }) }),
        map,
        opts,
      );
      expect(get(fs, "victim.account")).toMatchObject({ value: "XXXX4821", status: "ok", source: { kind: "receipt", bbox: { x0: 5 } } });
      expect(get(fs, "victim.bank")).toMatchObject({ value: "Kotak Mahindra Bank", status: "ok" });
      expect(fs.some((x) => x.key === "suspect.bank")).toBe(false);
    });
    it("a payer that is only a name makes no victim.account field", () => {
      const fs = buildReviewFields(base(), receipt({ payer: f("Meera lyer"), payerName: f("Meera lyer") }), map, opts);
      expect(fs.some((x) => x.key === "victim.account")).toBe(false);
    });
    it("cross-checks the receipt against the amounts the cited messages state, not the AI's figure", () => {
      const x = base({ payments: [{ ...base().payments[0], amount: "49999", sourceIds: ["m12", "receipt.amount"] }] });
      const fs = buildReviewFields(x, receipt(), map, { ...opts, messages: [msg("m12", "I have transferred ₹50,000 just now. UTR 418297365012")] });
      expect(get(fs, "payment.amount")).toMatchObject({ status: "mismatch", reason: "The receipt says ₹49,999; the chat says ₹50,000" });
    });
  });
});

describe("case-like suspects (F3 round 2: a device-side hint in the token map)", () => {
  const m: TokenMap = new Map([...map, ["[ACC-2]", { kind: "ACC", value: "50100482916375", caseLike: true }]]);
  it("are an account the user decides on, with the plain case-number question", () => {
    const x = base({ suspects: [{ token: "[ACC-2]", kind: "ACC", sourceIds: ["m5"], needsReview: true }] });
    const acc = get(buildReviewFields(x, receipt(), m, opts), "suspect.account");
    expect(acc.value).toBe("50100482916375");
    expect(acc.status).toBe("needs-check");
    expect(acc.reason).toBe("This may be a case number, not a bank account. Is it the scammer's?");
  });
  it("a payment to it means it is the account that was paid: never asked as a case number", () => {
    const x = base({
      payments: [{ amount: "50000", currency: "INR", toToken: "[ACC-2]", sourceIds: ["m12"] }],
      suspects: [{ token: "[ACC-2]", kind: "ACC", sourceIds: ["m5"] }],
    });
    const acc = get(buildReviewFields(x, receipt(), m, opts), "suspect.account");
    expect(acc.reason ?? "").not.toContain("case number");
  });
  it("a receipt mismatch on a case-like suspect is kept (worse wins)", () => {
    const x = base({
      payments: [{ amount: "49999", currency: "INR", toToken: "[ACC-2]", sourceIds: ["m12"] }],
      suspects: [{ token: "[ACC-2]", kind: "ACC", sourceIds: ["m5"] }],
    });
    const acc = get(buildReviewFields(x, receipt({ account: f("1111222233334") }), m, opts), "suspect.account");
    expect(acc.status).toBe("mismatch");
  });
});

describe("displayTimeline: a removal is noted even when it empties the line (U3)", () => {
  const ev = (id: string, summary: string) => ({ at: "2026-11-20T21:41+05:30", actor: "scammer" as const, summary, sourceIds: [id], quoted: true as const });
  for (const provider of ["rules", "gemini"] as const) {
    // a line that is only a link in an export's attachment form: the link is taken out, then the artefact, so the
    // line goes; the notice must stay
    for (const only of ["https://rbi-refund.example/claim.pdf (file attached)", "<attached: https://rbi-refund.example/claim>"]) {
      it(`${provider}: "${only}" is dropped, and removed is still set`, () => {
        const out = displayTimeline({ provider, timeline: [ev("m1", "Hello"), ev("m2", only)] } as never, map);
        expect(out.events.map((e) => e.sourceIds[0])).toEqual(["m1"]);
        expect(out.removed).toBe(true);
      });
    }
    it(`${provider}: a bare link stays as the removed mark, with the notice`, () => {
      const out = displayTimeline({ provider, timeline: [ev("m1", "https://rbi-refund.example/claim")] } as never, map);
      expect(out.events.map((e) => e.summary)).toEqual(["[removed]"]);
      expect(out.removed).toBe(true);
    });
  }
  it("nothing taken out: removed stays false, also when an artefact line goes", () => {
    expect(displayTimeline({ provider: "rules", timeline: [ev("m1", "Hello"), ev("m2", "<Media omitted>")] } as never, map).removed).toBe(false);
  });
});
