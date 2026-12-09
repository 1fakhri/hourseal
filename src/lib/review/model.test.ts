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
import type { ReceiptFields } from "@/lib/ocr/receipt";
import {
  applyReview,
  buildFieldsForReceipts,
  emptyReviewState,
  isoInZone,
  anchorReceipts,
  mergeSameRefPayments,
  normalizeAmountInput,
  overrideFor,
  removalKey,
  reportGate,
  stableKey,
  type ReviewInputs,
} from "./model";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";

/** The device pipeline end to end, with the rules provider standing in for the model. */
// upi-receipt-yen: an older model's read of the same receipt, where the ₹ came out as ¥ (the lookalike case)
function india(victim?: string, receiptFx = "upi-receipt.ocr.json"): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr(receiptFx), "IN");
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
    const map: TokenMap = new Map([
      ["[UTR-1]", { kind: "UTR", value: "418297365012" }],
      ["[UTR-9]", { kind: "UTR", value: "900000000009" }],
    ]);
    const msg = (id: string, text: string) => ({ id, line: 1, at: "2026-11-20T22:05:00+05:30", sender: "Meera Iyer", text, attachments: [], system: false });
    const receipts = [{ fileId: "r1", fields: { ref: { value: "418297365012", conf: 95 } } as ReceiptFields }];
    const messages = [msg("m9", "I have transferred ₹50,000 just now. UTR 418297365012")];
    const m = mergeSameRefPayments(x, receipts, messages, map);
    expect(m.payments).toHaveLength(2);
    expect(m.payments[0]).toMatchObject({ amount: "50000", toToken: "[UPI-1]", refToken: "[UTR-1]" });
    expect(m.payments[0].sourceIds).toEqual(["m9", "receipt.amount", "receipt.ref"]);
    expect(m.payments[1].amount).toBe("100");
    expect(x.payments).toHaveLength(3); // input untouched
    // H-1 (fix round 2): only through the receipt's own reference, stated in a message the twin cites
    expect(mergeSameRefPayments(x, receipts, [msg("m9", "I have transferred ₹50,000 just now.")], map).payments).toHaveLength(3);
    expect(mergeSameRefPayments(x, [{ fileId: "r1", fields: {} as ReceiptFields }], messages, map).payments).toHaveLength(3);
  });
});

/** A Gemini-like extraction seen live: the receipt's amount, citing the chat message too, no destination. */
function geminiLike(inputs: ReviewInputs): ReviewInputs {
  const m13 = inputs.opts.messages!.find((x) => x.text.startsWith("I have transferred"))!;
  const utr = inputs.x.payments.find((p) => p.refToken)!.refToken!;
  return {
    ...inputs,
    x: { ...inputs.x, provider: "gemini", payments: [{ amount: "49999", currency: "INR", at: "2026-11-20T21:41:00+05:30", refToken: utr, sourceIds: ["receipt.amount", "receipt.ref", m13.id] }] },
  };
}

describe("the chat's own figure and the receipt's payee", () => {
  it("shows the mismatch when the AI copied the receipt amount while citing the chat (I4)", () => {
    const { fields } = applyReview(geminiLike(india("Meera Iyer")), emptyReviewState());
    expect(fields.find((f) => f.key === "payment.amount")).toMatchObject({ status: "mismatch", reason: "The receipt says ₹49,999; the chat says ₹50,000" });
  });

  it("a payment that carries the UTR but cites only the receipt is tied to the chat message stating that UTR", () => {
    const g = geminiLike(india("Meera Iyer"));
    g.x.payments[0].sourceIds = ["receipt.amount", "receipt.ref", "receipt.payee"];
    const { fields } = applyReview(g, emptyReviewState());
    expect(fields.find((f) => f.key === "payment.amount")).toMatchObject({ status: "mismatch", reason: "The receipt says ₹49,999; the chat says ₹50,000" });
  });

  it("a payment with no destination takes the matched receipt's payee, so the call card names one payee (I5)", () => {
    const { fields } = applyReview(geminiLike(india("Meera Iyer")), emptyReviewState());
    const pb = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata"));
    const lines = pb.callCard!.lines.map((l) => l.text);
    expect(lines[2]).toBe("I paid to UPI ID secure.helpdesk.mh@okaxis.");
  });

  it("a destination the model gave but did not list as a suspect becomes one, so the call card still names one payee", () => {
    const g = geminiLike(india("Meera Iyer"));
    const upi = [...g.map].find(([, v]) => v.value === "secure.helpdesk.mh@okaxis")![0];
    g.x.payments[0].toToken = upi;
    g.x.suspects = g.x.suspects.filter((s) => s.token !== upi);
    const { fields } = applyReview(g, emptyReviewState());
    const lines = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata")).callCard!.lines.map((l) => l.text);
    expect(lines[2]).toBe("I paid to UPI ID secure.helpdesk.mh@okaxis.");
  });

  it("the call card uses the payer's account and bank, never the payer's name (C1)", () => {
    const { fields } = applyReview(india("Meera Iyer"), emptyReviewState());
    expect(fields.find((f) => f.key === "victim.account")?.value).toBe("XXXX4821");
    expect(fields.find((f) => f.key === "victim.bank")?.value).toBe("Kotak Mahindra Bank");
    expect(fields.some((f) => f.key === "suspect.bank" && /Kotak/.test(f.value))).toBe(false);
    const text = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata")).callCard!.lines.map((l) => l.text).join(" ");
    expect(text).not.toMatch(/lyer|Iyer/);
    expect(text).toContain("My bank is Kotak Mahindra Bank.");
    expect(text).toContain("My bank account is XXXX4821.");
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
    const { fields } = applyReview(india("Meera Iyer", "upi-receipt-yen.ocr.json"), emptyReviewState());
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
    // the FIR number the scammer wrote is listed for the user to decide (F3 round 1): they say it is not an account
    expect(reportGate(r)).toMatchObject({ ready: false, undecided: 1 });
    state = { ...state, removed: [...state.removed, ...[...r.needsReview].map((id) => r.tokens.get(id)!)] };
    r = applyReview(inputs, state);
    expect(reportGate(r)).toEqual({ ready: true, left: 0, unconfirmed: 0, undecided: 0, toRead: 0 });
    expect(r.fields.filter((f) => r.needsConfirm.has(f.id)).every((f) => f.confirmed)).toBe(true);
    // a confirmed mismatch is resolved for the playbook: the call card has the UTR and no "please check" note
    const pb = renderPlaybook(indiaPlaybook, r.fields, meta("in", "Asia/Kolkata"));
    expect(pb.callCard!.lines.map((l) => l.text).join("\n")).toContain("418297365012");
  });

  it("the story and the chronology must be read (confirmed) or edited before the report unlocks", () => {
    const inputs = india("Meera Iyer");
    let state = emptyReviewState();
    let r = applyReview(inputs, state);
    for (const k of ["scam.narrative", "scam.timeline"]) expect(r.needsConfirm.has(k), k).toBe(true);
    // confirm every number, keep every unsure suspect: still gated on the two texts
    for (const f of r.fields.filter((x) => r.needsConfirm.has(x.id) && !x.key.startsWith("scam."))) state = { ...state, confirmed: [...state.confirmed, stableKey(f, r)] };
    state = { ...state, kept: [...r.needsReview].map((id) => r.tokens.get(id)!) };
    r = applyReview(inputs, state);
    expect(reportGate(r)).toMatchObject({ ready: false, toRead: 2, unconfirmed: 2 });
    // reading the timeline confirms it; editing the story confirms the edited text
    const tl = r.fields.find((f) => f.key === "scam.timeline")!;
    const story = r.fields.find((f) => f.key === "scam.narrative")!;
    const o = overrideFor(story, "A caller said I was under digital arrest. I paid.", r)!;
    expect(o).toEqual({ t: "field", id: "scam.narrative", value: "A caller said I was under digital arrest. I paid." });
    expect(overrideFor(tl, "x", r)).toEqual({ t: "field", id: "scam.timeline", value: "x" });
    state = { ...state, overrides: [...state.overrides, o], confirmed: [...state.confirmed, stableKey(tl, r)] };
    r = applyReview(inputs, state);
    expect(reportGate(r).ready).toBe(true);
    const pb = renderPlaybook(indiaPlaybook, r.fields, meta("in", "Asia/Kolkata"));
    const letters = pb.letters.map((l) => l.text).join("\n");
    expect(letters).toContain("A caller said I was under digital arrest. I paid.");
    expect(letters).toContain(tl.value.split("\n")[0]);
  });

  it("a case reviewed before the chronology field existed never falls back to the unconfirmed AI timeline", () => {
    const r = applyReview(india("Meera Iyer"), emptyReviewState());
    const old = r.fields.filter((f) => f.key !== "scam.timeline");
    const m = { ...meta("in", "Asia/Kolkata"), timeline: [{ at: "2026-11-20T21:41:00+05:30", actor: "scammer", summary: "UNREVIEWED AI SUMMARY" }] };
    expect(JSON.stringify(renderPlaybook(indiaPlaybook, old, m))).not.toContain("UNREVIEWED AI SUMMARY");
  });

  it("letters never carry an unconfirmed story or chronology", () => {
    const r = applyReview(india("Meera Iyer"), emptyReviewState());
    const story = r.fields.find((f) => f.key === "scam.narrative")!;
    const tl = r.fields.find((f) => f.key === "scam.timeline")!;
    const pb = renderPlaybook(indiaPlaybook, r.fields, meta("in", "Asia/Kolkata"));
    const all = JSON.stringify(pb);
    expect(all).not.toContain(story.value.slice(0, 40));
    expect(all).not.toContain(tl.value.split("\n")[0]);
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
    const fields = buildFieldsForReceipts(mergeSameRefPayments(inputs.x, inputs.receipts, inputs.opts.messages!, inputs.map), inputs.receipts, inputs.map, inputs.opts);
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

  it("each receipt's payee name is that account's holder: form 2 names PT Verifikasi Aman; the chronology lists both (C2)", () => {
    const { fields } = applyReview(indonesia(), emptyReviewState());
    const pb = renderPlaybook(indonesiaPlaybook, fields, meta("id", "Asia/Jakarta"));
    const holder = (i: number) => pb.forms[i].steps.find((s) => s.title.startsWith("Step 3"))!.fields.find((f) => f.label.startsWith("Nama Pemilik"))!;
    expect(holder(0)).toMatchObject({ value: "PT Layanan Nasabah", missing: false });
    expect(holder(1)).toMatchObject({ value: "PT Verifikasi Aman", missing: false });
    expect(holder(1).note).toBeUndefined();
    const bank = (i: number) => pb.forms[i].steps.find((s) => s.title.startsWith("Step 3"))!.fields.find((f) => f.label.startsWith("Nama Bank"))!;
    expect([bank(0).value, bank(1).value]).toEqual(["BRI", "BCA"]);
    expect(bank(1).note).toBeUndefined();
    const kronologi = pb.letters.find((l) => l.id === "kronologi")!.text;
    expect(kronologi).toContain("PT Verifikasi Aman");
    expect(kronologi).toContain("PT Layanan Nasabah");
    expect(kronologi).toMatch(/Bank tujuan: BRI, BCA/);
  });

  it("a receipt no payment claims is backed by the chat message stating its amount and its account (model returned one payment)", () => {
    const inputs = indonesia();
    const acc2 = inputs.x.payments.find((p) => p.amount === "1500000")!;
    const x = { ...inputs.x, payments: [acc2] };
    const { fields } = applyReview({ ...inputs, x }, emptyReviewState());
    const amounts = fields.filter((f) => f.key === "payment.amount");
    expect(amounts.map((f) => [f.value, f.status, f.source.kind === "receipt" ? f.source.fileId : null])).toEqual([
      ["1500000", "ok", "r2"],
      ["2500000", "ok", "r1"],
    ]);
    const pb = renderPlaybook(indonesiaPlaybook, fields, meta("id", "Asia/Jakarta"));
    expect(pb.forms).toHaveLength(2);
    const holders = pb.forms.map((f) => f.steps.find((s) => s.title.startsWith("Step 3"))!.fields.find((y) => y.label.startsWith("Nama Pemilik"))!.value);
    expect(holders.sort()).toEqual(["PT Layanan Nasabah", "PT Verifikasi Aman"]);
    expect(pb.forms.every((f) => !(f.notes ?? []).some((n) => /by order/.test(n)))).toBe(true);
  });

  it("removing an AI-listed name that equals a receipt's payee name sticks; undo brings it back", () => {
    const inputs = indonesia();
    const nameTok = [...inputs.map].find(([, v]) => v.kind === "NAME" && v.value === "PT Layanan Nasabah")![0];
    const x = { ...inputs.x, suspects: [...inputs.x.suspects.filter((s) => s.token !== nameTok), { token: nameTok, kind: "NAME" as const, sourceIds: ["m7"] }] };
    const withName = { ...inputs, x };
    let r = applyReview(withName, emptyReviewState());
    const f = r.fields.find((y) => y.key === "suspect.name" && y.value === "PT Layanan Nasabah")!;
    expect(r.tokens.get(f.id)).toBe(nameTok);
    const removed = [removalKey(f, r)];
    r = applyReview(withName, { ...emptyReviewState(), removed });
    expect(r.fields.some((y) => y.key === "suspect.name" && y.value === "PT Layanan Nasabah")).toBe(false);
    r = applyReview(withName, emptyReviewState()); // undo
    expect(r.fields.filter((y) => y.key === "suspect.name" && y.value === "PT Layanan Nasabah")).toHaveLength(1);
  });

  it("any suspect can be removed, a receipt name too, and comes back on undo (I3)", () => {
    const inputs = indonesia();
    let r = applyReview(inputs, emptyReviewState());
    const acc = r.fields.find((f) => f.key === "suspect.account" && f.value === "0231847562")!;
    const name = r.fields.find((f) => f.key === "suspect.name" && f.value === "PT Verifikasi Aman")!;
    const keys = [removalKey(acc, r), removalKey(name, r)];
    r = applyReview(inputs, { ...emptyReviewState(), removed: keys });
    expect(r.fields.some((f) => f.value === "0231847562" && f.key === "suspect.account")).toBe(false);
    expect(r.fields.some((f) => f.value === "PT Verifikasi Aman" && f.key === "suspect.name")).toBe(false);
    r = applyReview(inputs, emptyReviewState());
    expect(r.fields.some((f) => f.value === "PT Verifikasi Aman")).toBe(true);
  });

  it("an account number the chat calls an FIR / complaint number is flagged for the user to decide", () => {
    const inputs = india("Meera Iyer");
    const m5 = inputs.opts.messages!.find((m) => m.text.includes("FIR No."))!;
    const fir = [...inputs.map].find(([, v]) => v.value.includes("11842"));
    expect(fir, "the chat's FIR number is tokenized").toBeDefined();
    if (!fir) return;
    const x = { ...inputs.x, suspects: [...inputs.x.suspects, { token: fir[0], kind: "ACC" as const, sourceIds: [m5.id] }] };
    const r = applyReview({ ...inputs, x }, emptyReviewState());
    const f = r.fields.find((y) => y.key === "suspect.account" && y.value.includes("11842"))!;
    expect(r.needsReview.has(f.id)).toBe(true);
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
    const merged = buildFieldsForReceipts(mergeSameRefPayments(inputs.x, inputs.receipts, inputs.opts.messages!, inputs.map), inputs.receipts, inputs.map, inputs.opts).filter((f) => f.key === "payment.amount");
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
