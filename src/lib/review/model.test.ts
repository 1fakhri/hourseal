import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { indiaPlaybook } from "@/lib/playbooks/in";
import type { ExtractionResult } from "@/lib/ai/schema";
import {
  applyReview,
  buildFieldsForReceipts,
  emptyReviewState,
  isoInZone,
  anchorReceipts,
  groundPayments,
  mergeSameRefPayments,
  normalizeAmountInput,
  overrideFor,
  reportGate,
  stableKey,
  type ReviewInputs,
} from "./model";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";

/** The device pipeline end to end, with the rules provider standing in for the model. */
function india(victim?: string): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim, map });
  const x = rulesExtract(req.body);
  return { x, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
}
function indonesia(): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-id.txt"), { tz: "Asia/Jakarta" });
  const r1 = parseReceipt(ocr("bca-receipt.ocr.json"), "ID");
  const r2 = parseReceipt(ocr("bca-receipt-2.ocr.json"), "ID");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [r1, r2], victim: "Dewi Lestari", map });
  const x = rulesExtract(req.body);
  return {
    x,
    receipts: [
      { fileId: "r1", fields: r1 },
      { fileId: "r2", fields: r2 },
    ],
    map,
    opts: { tz: "Asia/Jakarta", country: "id", messages: parsed.messages },
  };
}
const meta = (country: "in" | "id", tz: string) => ({ country, role: "victim" as const, tz, openedAt: "2026-11-20T17:00:00.000Z" });

describe("mergeSameRefPayments", () => {
  it("folds a receipt-only payment into the chat payment with the same UTR (one transaction, two sources)", () => {
    const x: ExtractionResult = {
      provider: "rules",
      scamType: "other",
      tactic: "t",
      timeline: [],
      narrative: "n",
      suspects: [],
      payments: [
        { amount: "50000", currency: "INR", refToken: "[UTR-1]", toToken: "[UPI-1]", sourceIds: ["m9"] },
        { amount: "49999.00", currency: "INR", refToken: "[UTR-1]", toToken: "[UPI-2]", sourceIds: ["receipt.amount", "receipt.ref"] },
        { amount: "100", currency: "INR", refToken: "[UTR-9]", sourceIds: ["receipt.amount"] },
      ],
    };
    const m = mergeSameRefPayments(x);
    expect(m.payments).toHaveLength(2);
    expect(m.payments[0]).toMatchObject({ amount: "50000", toToken: "[UPI-1]", refToken: "[UTR-1]" });
    expect(m.payments[0].sourceIds).toEqual(["m9", "receipt.amount", "receipt.ref"]);
    expect(m.payments[1].amount).toBe("100");
    expect(x.payments).toHaveLength(3); // input untouched
  });
});

describe("groundPayments", () => {
  it("takes a chat payment's amount from its own source messages when the AI copied the receipt's", () => {
    const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
    const m = parsed.messages.find((x) => x.text.startsWith("I have transferred"))!;
    const x: ExtractionResult = {
      provider: "gemini",
      scamType: "digital_arrest",
      tactic: "t",
      timeline: [],
      narrative: "n",
      suspects: [],
      payments: [
        { amount: "49999", currency: "INR", refToken: "[UTR-1]", sourceIds: [m.id, "receipt.amount"] },
        { amount: "100", currency: "INR", sourceIds: ["receipt.amount"] },
      ],
    };
    const g = groundPayments(x, parsed.messages, "in");
    expect(g.payments[0].amount).toBe("50000");
    expect(g.payments[1].amount).toBe("100"); // no chat source: as the AI gave it
    // a chat-only payment (no receipt cited) is left as the AI read it
    const chatOnly = groundPayments({ ...x, payments: [{ ...x.payments[0], sourceIds: [m.id] }] }, parsed.messages, "in");
    expect(chatOnly.payments[0].amount).toBe("49999");
    // citing only the receipt: the UTR ties it to the chat message that states it
    const map: TokenMap = new Map([["[UTR-1]", { kind: "UTR", value: "418297365012" }]]);
    const onlyReceipt = groundPayments({ ...x, payments: [{ ...x.payments[0], sourceIds: ["receipt.amount", "receipt.ref"] }] }, parsed.messages, "in", map);
    expect(onlyReceipt.payments[0]).toMatchObject({ amount: "50000", sourceIds: ["receipt.amount", "receipt.ref", m.id] });
    const same = groundPayments({ ...x, payments: [{ ...x.payments[0], amount: "50000" }] }, parsed.messages, "in");
    expect(same.payments[0].amount).toBe("50000");
  });
});

describe("anchorReceipts", () => {
  it("when the AI reported no payment for the receipt's UTR, the chat message stating it becomes the chat side", () => {
    const inputs = india("Meera Iyer");
    const none: ReviewInputs = { ...inputs, x: { ...inputs.x, payments: [] } };
    const fields = applyReview(none, emptyReviewState()).fields;
    const amount = fields.filter((f) => f.key === "payment.amount");
    expect(amount).toHaveLength(1);
    expect(amount[0]).toMatchObject({ status: "mismatch", reason: "The receipt says ₹49,999; the chat says ₹50,000" });
    const a = anchorReceipts({ ...inputs.x, payments: [] }, inputs.receipts, inputs.opts.messages!, inputs.map, "in");
    expect(a.payments).toHaveLength(1);
    expect(a.payments[0]).toMatchObject({ amount: "50000", currency: "INR" });
    expect(inputs.map.get(a.payments[0].refToken!)?.value).toBe("418297365012");
    // a payment that already carries the UTR is left alone
    expect(anchorReceipts(inputs.x, inputs.receipts, inputs.opts.messages!, inputs.map, "in").payments).toEqual(inputs.x.payments);
  });
});

describe("India review (rules provider)", () => {
  it("shows the receipt ₹49,999 vs chat ₹50,000 mismatch on one payment, with the OCR doubt as a note", () => {
    const { fields } = applyReview(india("Meera Iyer"), emptyReviewState());
    const amounts = fields.filter((f) => f.key === "payment.amount");
    expect(amounts).toHaveLength(1);
    expect(amounts[0].status).toBe("mismatch");
    expect(amounts[0].reason).toBe("The receipt says ₹49,999; the chat says ₹50,000");
    expect(amounts[0].source).toMatchObject({ kind: "receipt", fileId: "r1" });
    expect(amounts[0].notes?.join(" ")).toMatch(/₹ sign/);
    const ref = fields.find((f) => f.key === "payment.ref")!;
    expect(ref.value).toBe("418297365012");
  });

  it("gates the report until every number is confirmed; confirmations survive a rebuild", () => {
    const inputs = india("Meera Iyer");
    let state = emptyReviewState();
    let r = applyReview(inputs, state);
    const gate = reportGate(r);
    expect(gate.ready).toBe(false);
    expect(gate.left).toBeGreaterThan(0);
    for (const f of r.fields.filter((x) => r.needsConfirm.has(x.id))) state = { ...state, confirmed: [...state.confirmed, stableKey(f, r)] };
    r = applyReview(inputs, state);
    expect(reportGate(r)).toEqual({ ready: true, left: 0, unconfirmed: 0, undecided: 0 });
    expect(r.fields.filter((f) => r.needsConfirm.has(f.id)).every((f) => f.confirmed)).toBe(true);
    // a confirmed mismatch is resolved for the playbook: the call card has the UTR and no "please check" note
    const pb = renderPlaybook(indiaPlaybook, r.fields, meta("in", "Asia/Kolkata"));
    expect(pb.callCard!.lines.map((l) => l.text).join("\n")).toContain("418297365012");
  });

  it("editing the receipt amount re-runs the checks and asks for a fresh confirmation", () => {
    const inputs = india("Meera Iyer");
    let state = emptyReviewState();
    let r = applyReview(inputs, state);
    const amount = r.fields.find((f) => f.key === "payment.amount")!;
    state = { ...state, confirmed: [stableKey(amount, r)] };
    const o = overrideFor(amount, "50000", r);
    expect(o).toEqual({ t: "receipt", fileId: "r1", key: "amount", value: "50000" });
    state = { ...state, overrides: [o!], confirmed: [] };
    r = applyReview(inputs, state);
    const after = r.fields.find((f) => f.key === "payment.amount")!;
    expect(after.value).toBe("50000");
    expect(after.status).toBe("ok"); // the ₹ doubt is gone: the user typed it
    expect(after.confirmed).toBe(false);
  });

  it("editing a chat-sourced suspect changes the token's value on the device only", () => {
    const inputs = india("Meera Iyer");
    const r = applyReview(inputs, emptyReviewState());
    const upi = r.fields.find((f) => f.key === "suspect.upi" && f.value === "rbi.safecustody@oksbi")!;
    const o = overrideFor(upi, "rbi.safe@oksbi", r)!;
    expect(o.t).toBe("token");
    const r2 = applyReview(inputs, { ...emptyReviewState(), overrides: [o] });
    expect(r2.fields.some((f) => f.key === "suspect.upi" && f.value === "rbi.safe@oksbi")).toBe(true);
    expect(inputs.map.get((o as { token: string }).token)?.value).toBe("rbi.safecustody@oksbi"); // the stored map is untouched
    // the payee UPI the rules found on the receipt points at the receipt, not at "you"
    expect(r.fields.find((f) => f.key === "suspect.upi" && f.value === "secure.helpdesk.mh@okaxis")?.source).toMatchObject({ kind: "receipt", fileId: "r1" });
  });

  it("without a confirmed victim, the victim's own details come back for review: keep or remove", () => {
    const inputs = indonesia();
    const parsed = parseWhatsAppExport(chatFx("android-id.txt"), { tz: "Asia/Jakarta" });
    const map: TokenMap = new Map();
    const req = buildAiRequest({ caseId: CASE, country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [inputs.receipts[0].fields], map });
    const noVictim: ReviewInputs = { ...inputs, x: rulesExtract(req.body), map };
    let r = applyReview(noVictim, emptyReviewState());
    const phone = r.fields.find((f) => f.key === "suspect.phone")!;
    expect(r.needsReview.has(phone.id)).toBe(true);
    expect(reportGate(r).undecided).toBe(1);
    const token = r.tokens.get(phone.id)!;
    r = applyReview(noVictim, { ...emptyReviewState(), removed: [token] });
    expect(r.fields.some((f) => f.key === "suspect.phone")).toBe(false);
    expect(reportGate(r).undecided).toBe(0);
  });

  it("an entered bank name becomes a confirmed user value", () => {
    const inputs = india("Meera Iyer");
    const r = applyReview(inputs, emptyReviewState());
    const bank = r.fields.find((f) => f.key === "victim.bank")!;
    const o = overrideFor(bank, "Kotak Mahindra Bank", r)!;
    expect(o).toEqual({ t: "field", id: "victim.bank", value: "Kotak Mahindra Bank" });
    const r2 = applyReview(inputs, { ...emptyReviewState(), overrides: [o] });
    expect(r2.fields.find((f) => f.key === "victim.bank")).toMatchObject({ value: "Kotak Mahindra Bank", confirmed: true, status: "ok", source: { kind: "user" } });
  });
});

describe("Indonesia: two receipts, two accounts", () => {
  it("backs each payment with its own receipt and renders one IASC form per suspect account", () => {
    const inputs = indonesia();
    const fields = buildFieldsForReceipts(mergeSameRefPayments(inputs.x), inputs.receipts, inputs.map, inputs.opts);
    const amounts = fields.filter((f) => f.key === "payment.amount");
    expect(amounts.map((f) => [f.value, f.status, f.source.kind === "receipt" ? f.source.fileId : null])).toEqual([
      ["2500000", "ok", "r1"],
      ["1500000", "ok", "r2"],
    ]);
    const accounts = fields.filter((f) => f.key === "suspect.account");
    expect(accounts.map((f) => f.value)).toEqual(["7712 0098 341", "0231847562"]);
    // each account is checked against its own receipt's bank
    expect(accounts[0].reason).toMatch(/BRI accounts usually have 15 digits/);
    expect(accounts[1].status).toBe("ok");
    expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
    const pb = renderPlaybook(indonesiaPlaybook, fields, meta("id", "Asia/Jakarta"));
    expect(pb.forms).toHaveLength(2);
    expect(pb.forms[0].title).toBe("IASC report (1 of 2)");
    const step3 = (i: number) => pb.forms[i].steps.find((s) => s.title.startsWith("Step 3"))!;
    expect(step3(0).fields.find((f) => f.label.startsWith("Nomor Rekening"))!.value).toBe("7712 0098 341");
    expect(step3(1).fields.find((f) => f.label.startsWith("Nomor Rekening"))!.value).toBe("0231847562");
    expect(step3(1).fields.find((f) => f.label.startsWith("Nama Bank"))!.value).toBe("BCA");
    const step4 = (i: number) => pb.forms[i].steps.find((s) => s.title.startsWith("Step 4"))!;
    expect(step4(1).fields.find((f) => f.label.startsWith("Nominal"))!.value).toBe("Rp 1.500.000");
  });

  it("a payment's reference listed as a suspect account by the model is not a suspect account", () => {
    const inputs = indonesia();
    const ref = inputs.x.payments.find((p) => p.refToken)?.refToken ?? "[ACC-9]";
    const x = { ...inputs.x, payments: inputs.x.payments.map((p, i) => (i === 0 ? { ...p, refToken: ref } : p)) };
    if (!inputs.map.has(ref)) inputs.map.set(ref, { kind: "ACC", value: "20261120214135881" });
    x.suspects = [...x.suspects, { token: ref, kind: "ACC", sourceIds: ["receipt.ref"] }];
    const { fields } = applyReview({ ...inputs, x }, emptyReviewState());
    expect(fields.filter((f) => f.key === "suspect.account").map((f) => f.value)).toEqual(["7712 0098 341", "0231847562"]);
  });

  it("one receipt: buildReviewFields as is; without the same-UTR merge the rules output splits the payment in two", () => {
    const inputs = india("Meera Iyer");
    const split = buildFieldsForReceipts(inputs.x, inputs.receipts, inputs.map, inputs.opts).filter((f) => f.key === "payment.amount");
    expect(split).toHaveLength(2);
    expect(split.some((f) => f.status === "mismatch")).toBe(false); // the ₹50,000 vs ₹49,999 conflict is hidden
    const merged = buildFieldsForReceipts(mergeSameRefPayments(inputs.x), inputs.receipts, inputs.map, inputs.opts).filter((f) => f.key === "payment.amount");
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ status: "mismatch", source: { kind: "receipt", fileId: "r1" } });
  });
});

describe("input helpers", () => {
  it("normalizes typed amounts", () => {
    expect(normalizeAmountInput("₹49,999.00", "in")).toBe("49999.00");
    expect(normalizeAmountInput("50000", "in")).toBe("50000");
    expect(normalizeAmountInput("Rs 2,40,000", "in")).toBe("240000");
    expect(normalizeAmountInput("Rp 2.500.000", "id")).toBe("2500000");
    expect(normalizeAmountInput("2.500.000,50", "id")).toBe("2500000.50");
    expect(normalizeAmountInput("abc", "in")).toBeNull();
    expect(normalizeAmountInput("", "in")).toBeNull();
  });
  it("writes an instant as ISO with the zone's offset", () => {
    expect(isoInZone(Date.parse("2026-11-20T16:11:00Z"), "Asia/Kolkata")).toBe("2026-11-20T21:41:00+05:30");
    expect(isoInZone(Date.parse("2026-11-20T14:41:35Z"), "Asia/Jakarta")).toBe("2026-11-20T21:41:35+07:00");
  });
});
