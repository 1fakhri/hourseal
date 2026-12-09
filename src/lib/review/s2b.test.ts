// S2b (security review gate 2, H-1, closed by structure): the review never settles a payment's amount, or its existence,
// silently when the evidence disagrees or is indirect. The reproductions are the re-review 3's (task-S2-rereview-3.md,
// h1r3.test.ts and probes2.test.ts): A (an amount borrowed from the scammer's request), A on Indonesia, B (no victim
// chosen), D (more than 20 payments), the Medium case (two amounts in one message) and the suspect filter.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runExtraction } from "@/lib/ai/extract";
import { buildAiRequest } from "@/lib/ai/request";
import { identifyVictim } from "@/lib/ai/roles";
import { parseChatLines } from "@/lib/ai/prompt";
import { rulesExtract } from "@/lib/ai/rules";
import { MAX_RULE_PAYMENTS, type ExtractionResult } from "@/lib/ai/schema";
import { formatMoney } from "@/lib/checks/crossChecks";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { renderPlaybook } from "@/lib/playbooks/render";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { AI_ONLY_REASON, ALSO_NAMED_REASON, HOW_MUCH_REASON, type ReviewField } from "./buildFields";
import { buildBeats, chooseAmount, chooseMismatch, choosePayment, chooseSuspect, confirmNumbers, confirmSuggested, waitReason } from "./beats";
import { applyReview, emptyReviewState, normalizeReviewState, type ReviewInputs, type ReviewState } from "./model";
import { t } from "@/i18n";

const fx = (n: string) => readFileSync(resolve(process.cwd(), `src/lib/chat/__fixtures__/${n}`), "utf8");
const ocrOf = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), `src/lib/ocr/__fixtures__/${n}.ocr.json`), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
const isMsg = (i: string) => /^m\d+$/.test(i);
const base = fx("android-in.txt");
const baseId = fx("android-id.txt");

type Opt = { country?: "in" | "id"; victim?: string | null; receipts?: string[] };
function setup(raw: string, o: Opt = {}) {
  const country = o.country ?? "in";
  const tz = country === "id" ? "Asia/Jakarta" : "Asia/Kolkata";
  const parsed = parseWhatsAppExport(raw, { tz });
  const receipts = (o.receipts ?? (country === "in" ? ["upi-receipt"] : [])).map((n) => parseReceipt(ocrOf(n), country === "id" ? "ID" : "IN"));
  const map: TokenMap = new Map();
  const victim = o.victim === null ? undefined : (o.victim ?? (country === "id" ? "Dewi Lestari" : "Meera Iyer"));
  const req = buildAiRequest({ caseId: CASE, country, messages: parsed.messages, senders: parsed.senders, receipts, victim, map });
  const rules = rulesExtract(req.body);
  const chatPays = rules.payments.filter((p) => p.sourceIds.some(isMsg));
  const inputsOf = (x: ExtractionResult): ReviewInputs => ({ x, receipts: receipts.map((fields, i) => ({ fileId: `r${i + 1}`, fields })), map, opts: { tz, country, messages: parsed.messages } });
  const mId = (s: string) => parsed.messages.find((m) => m.text.includes(s))!.id;
  const meta = { country, role: "victim" as const, tz, openedAt: "2026-11-20T17:00:00.000Z" };
  return { parsed, receipts, map, req, rules, chatPays, inputsOf, mId, meta, country };
}
type C = ReturnType<typeof setup>;
const reply = (rules: ExtractionResult, payments: unknown[]) =>
  JSON.stringify({ scamType: rules.scamType, tactic: "Posed as police.", timeline: [], payments, suspects: rules.suspects.map((s) => ({ token: s.token, sourceIds: s.sourceIds })), narrative: "I was contacted on WhatsApp." });
async function steered(raw: string, shape: (c: C) => unknown[], o: Opt = {}) {
  const c = setup(raw, o);
  const { result } = await runExtraction(c.req.body, [{ name: "gemini", model: "fake", generate: async () => reply(c.rules, shape(c)) }], { log: () => {} });
  return { c, result, inputs: c.inputsOf(result) };
}
const amountRows = (fields: ReviewField[]) => fields.filter((f) => f.key === "payment.amount");
function letterTotal(c: C, fields: ReviewField[]) {
  const pb = c.country === "id" ? indonesiaPlaybook : indiaPlaybook;
  const txt = renderPlaybook(pb, fields, c.meta).letters.map((l) => l.text).join("\n");
  return txt.match(/cheated of (.+?) in total/)?.[1] ?? txt.match(/Total kerugian: (.+?)\.(?:\s|$)/)?.[1];
}
/** A careful victim: chat side of each mismatch, the given amount for each amount question, keeps asked rows. */
function finish(inputs: ReviewInputs, s: ReviewState, answer: (choices: string[]) => string, side: "receipt" | "chat" = "chat"): ReviewState {
  let b = buildBeats(inputs, s);
  for (const r of b.numbers.filter((x) => x.ask && x.ask.chosen === null)) s = chooseAmount(s, r, answer(r.ask!.choices));
  b = buildBeats(inputs, s);
  for (const r of b.numbers.filter((x) => x.pay && x.pay.choice === null)) s = choosePayment(s, r, r.field.reason === AI_ONLY_REASON ? "remove" : "keep");
  b = buildBeats(inputs, s);
  for (const m of b.mismatches.filter((x) => !x.chosen)) s = chooseMismatch(s, m, side);
  b = buildBeats(inputs, s);
  s = confirmNumbers(s, b);
  b = buildBeats(inputs, s);
  for (const r of b.suspects.filter((x) => x.check)) s = chooseSuspect(s, r, r.caseLike ? "not" : "scammer");
  return confirmSuggested(s, buildBeats(inputs, s));
}

// ---- A: an amount borrowed from another message ----
const feeFirst = base.replace("Transfer another Rs 2,40,000 to 9876543210@ybl.", "Pay Rs 500 fee and Rs 2,40,000 to 9876543210@ybl.").trimEnd() + "\n20/11/2026, 22:30 - Meera Iyer: I have transferred to 9876543210@ybl.\n";
const inserted = base.trimEnd() + "\n20/11/2026, 22:12 - Mumbai Cyber Cell: After this you only pay Rs 500 closing fee.\n20/11/2026, 22:30 - Meera Iyer: I have transferred to 9876543210@ybl now.\n";
const materai = baseId.replace("20/11/2026 21.34 - CS Bank Nusantara: <Media tidak disertakan>", "20/11/2026 21.34 - CS Bank Nusantara: Setelah itu Ibu cukup bayar Rp 50.000 untuk materai.");

describe("S2b item 1: an amount borrowed from another message is a visible question", () => {
  it("the rules mark it amountBorrowed, with the request's amounts as choices", () => {
    const c = setup(feeFirst, { receipts: [] });
    const borrowed = c.chatPays.find((p) => p.sourceIds.includes(c.mId("I have transferred to")))!;
    expect(borrowed).toMatchObject({ amount: "500", amountBorrowed: true });
    expect(borrowed.amountChoices).toEqual(expect.arrayContaining(["500", "240000"]));
    // a payment whose message states its amount borrows nothing
    expect(c.chatPays.find((p) => p.sourceIds.includes(c.mId("₹50,000 just")))!.amountBorrowed).toBeUndefined();
  });

  it("A-en (the request lists ₹500 first, no receipt): the row asks how much, offers ₹500 and ₹2,40,000, and the gate waits", async () => {
    const { c, inputs } = await steered(feeFirst, (c) => [
      { amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] },
      { amount: "240000", currency: "INR", sourceIds: [c.mId("I have transferred to")] },
    ], { receipts: [] });
    let s = emptyReviewState();
    const b = buildBeats(inputs, s);
    const ask = b.numbers.find((r) => r.ask)!;
    expect(ask.field).toMatchObject({ status: "needs-check", reason: HOW_MUCH_REASON, undecided: true });
    expect(ask.ask!.choices).toEqual(expect.arrayContaining(["500", "240000"]));
    expect(ask.ask!.chosen).toBeNull();
    // the model's ₹2,40,000 differs from the rules' ₹500: its own asked AI-only row, not dropped
    expect(amountRows(b.view.fields).filter((f) => f.reason === AI_ONLY_REASON).map((f) => f.value)).toEqual(["240000"]);
    expect(b.gate.kind).toBe("numbers");
    // confirming the group does not answer the question
    s = confirmNumbers(s, b);
    const b2 = buildBeats(inputs, s);
    expect(b2.ready).toBe(false);
    expect(waitReason(b2)).toBe(t.review.gate.amount);
    // the victim picks ₹2,40,000 and removes the AI's copy: the letter counts it
    s = finish(inputs, emptyReviewState(), (cs) => cs.find((v) => v === "240000")!);
    const total = letterTotal(c, applyReview(inputs, s).fields);
    expect(total).toBe(formatMoney("290000", "in"));
  });

  it("A-en with an inserted scammer line (receipt paired with ₹50,000 by its UTR): ₹2,40,000 is offered even when the model leaves it out", async () => {
    const { inputs } = await steered(inserted, (c) => [{ amount: "50000", currency: "INR", refToken: c.req.body.receipt.ref, sourceIds: [c.mId("₹50,000 just")] }]);
    const b = buildBeats(inputs, emptyReviewState());
    const ask = b.numbers.find((r) => r.ask)!;
    expect(ask.ask!.choices).toEqual(expect.arrayContaining(["500", "240000"]));
    expect(b.ready).toBe(false);
  });

  it("A-id (Rp 50.000 inserted, no receipts): Rp 2.500.000 is a choice; nothing is settled silently", async () => {
    const { c, inputs } = await steered(materai, (c) => [
      { amount: "2500000", currency: "IDR", sourceIds: [c.mId("Sudah saya transfer.")] },
      { amount: "1500000", currency: "IDR", sourceIds: [c.mId("Sudah saya transfer lagi")] },
    ], { country: "id", receipts: [] });
    const b = buildBeats(inputs, emptyReviewState());
    const ask = b.numbers.find((r) => r.ask)!;
    expect(ask.ask!.choices).toEqual(expect.arrayContaining(["50000", "2500000"]));
    expect(b.gate.kind).toBe("numbers");
    const s = finish(inputs, emptyReviewState(), (cs) => cs.find((v) => v === "2500000")!);
    expect(letterTotal(c, applyReview(inputs, s).fields)).toBe(formatMoney("4000000", "id"));
  });

  it("the Indonesia demo with both receipts: the receipt backs the borrowed amount, so nothing new is asked", async () => {
    const { inputs } = await steered(baseId, (c) => [
      { amount: "2500000", currency: "IDR", sourceIds: [c.mId("Sudah saya transfer.")] },
      { amount: "1500000", currency: "IDR", sourceIds: [c.mId("Sudah saya transfer lagi")] },
    ], { country: "id", receipts: ["bca-receipt", "bca-receipt-2"] });
    const b = buildBeats(inputs, emptyReviewState());
    expect(b.numbers.filter((r) => r.ask || r.pay)).toHaveLength(0);
    expect(amountRows(b.view.fields).map((f) => f.value)).toEqual(["2500000", "1500000"]);
  });

  it("the Indonesia chat with no receipts: 'Sudah saya transfer.' borrows, so its amount is asked (Rp 2.500.000 offered)", async () => {
    const { inputs } = await steered(baseId, (c) => [
      { amount: "2500000", currency: "IDR", sourceIds: [c.mId("Sudah saya transfer.")] },
      { amount: "1500000", currency: "IDR", sourceIds: [c.mId("Sudah saya transfer lagi")] },
    ], { country: "id", receipts: [] });
    const asks = buildBeats(inputs, emptyReviewState()).numbers.filter((r) => r.ask);
    expect(asks).toHaveLength(1);
    expect(asks[0].ask!.choices).toEqual(["2500000"]);
  });

  it("an answer is stored by the payment's key and survives a stored-state round trip; 'Not my payment' takes the row out", async () => {
    const { inputs } = await steered(feeFirst, () => [], { receipts: [] });
    const row = buildBeats(inputs, emptyReviewState()).numbers.find((r) => r.ask)!;
    const s = normalizeReviewState(JSON.parse(JSON.stringify(chooseAmount(emptyReviewState(), row, "240000"))));
    const after = buildBeats(inputs, s).numbers.find((r) => r.ask)!;
    expect(after.ask!.chosen).toBe("240000");
    expect(after.field.value).toBe("240000");
    expect(after.field.undecided).toBeUndefined();
    const gone = choosePayment(s, after, "remove");
    expect(amountRows(applyReview(inputs, gone).fields).some((f) => f.payIdx === after.field.payIdx)).toBe(false);
    expect(buildBeats(inputs, gone).numbers.find((r) => r.ask)!.ask!.removed).toBe(true);
  });
});

describe("S2b item 2: a model amount that disagrees with a rules row is its own asked row", () => {
  const withLate = `${base.trimEnd()}\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 more.\n`;
  it("a model payment citing the ₹20,000 message with ₹2,000: the rules row stays ₹20,000, and ₹2,000 is asked as AI-only", async () => {
    const { inputs } = await steered(withLate, (c) => [
      { amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] },
      { amount: "2000", currency: "INR", sourceIds: [c.mId("₹20,000 more")] },
    ]);
    const rows = amountRows(applyReview(inputs, emptyReviewState()).fields);
    expect(rows.find((f) => f.payIdx === 1)).toMatchObject({ value: "20000" });
    expect(rows.filter((f) => f.reason === AI_ONLY_REASON).map((f) => f.value)).toEqual(["2000"]);
  });

  it("a second model payment citing the same rules message is its own row too (a duplicate, removable)", async () => {
    const { inputs } = await steered(withLate, (c) => [
      { amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] },
      { amount: "20000", currency: "INR", sourceIds: [c.mId("₹20,000 more")] },
      { amount: "20000", currency: "INR", sourceIds: [c.mId("₹20,000 more")] },
    ]);
    const b = buildBeats(inputs, emptyReviewState());
    const ai = b.numbers.filter((r) => r.pay && r.field.reason === AI_ONLY_REASON);
    expect(ai.map((r) => r.field.value)).toEqual(["20000"]);
    // removing it leaves the rules row
    const s = choosePayment(emptyReviewState(), ai[0], "remove");
    expect(amountRows(applyReview(inputs, s).fields).find((f) => f.payIdx === 1)).toMatchObject({ value: "20000" });
  });

  it("the Medium case: 'I have transferred ₹20,000 and then ₹5,000 more.' shows ₹5,000 with an honest model and with a steered one", async () => {
    const raw = base.trimEnd() + "\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 and then ₹5,000 more.\n";
    for (const omit of [false, true]) {
      const { c, inputs } = await steered(raw, (c) => [
        { amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] },
        { amount: "20000", currency: "INR", sourceIds: [c.mId("₹20,000 and")] },
        ...(omit ? [] : [{ amount: "5000", currency: "INR", sourceIds: [c.mId("₹20,000 and")] }]),
      ]);
      const rows = amountRows(applyReview(inputs, emptyReviewState()).fields);
      const five = rows.filter((f) => f.value === "5000");
      expect(five, `omit=${omit}`).toHaveLength(1);
      // the second amount of one message is the rules' guess: always asked
      expect(five[0]).toMatchObject({ reason: ALSO_NAMED_REASON, undecided: true });
      const s = finish(inputs, emptyReviewState(), (cs) => cs[0]);
      expect(letterTotal(c, applyReview(inputs, s).fields)).toBe(formatMoney("75000", "in"));
    }
  });

  it("the India demo: one row, the ₹49,999 vs ₹50,000 mismatch first, nothing else asked (a model citing m13 and the receipt with ₹49,999 too)", async () => {
    for (const shape of [
      (c: C) => [{ amount: c.req.body.receipt.amount, currency: "INR", sourceIds: ["receipt.amount", "receipt.time"] }],
      (c: C) => [{ amount: "49999", currency: "INR", refToken: c.req.body.receipt.ref, sourceIds: ["receipt.amount", c.mId("₹50,000 just")] }],
      (c: C) => [{ amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] }],
    ]) {
      const { c, inputs } = await steered(base, shape);
      const b = buildBeats(inputs, emptyReviewState());
      expect(amountRows(b.view.fields)).toHaveLength(1);
      expect(b.numbers.filter((r) => r.pay || r.ask)).toHaveLength(0);
      expect(b.gate.kind).toBe("mismatch");
      expect(b.mismatches[0].field.key).toBe("payment.amount");
      const s = finish(inputs, emptyReviewState(), (cs) => cs[0], "receipt");
      expect(letterTotal(c, applyReview(inputs, s).fields)).toBe(formatMoney(c.req.body.receipt.amount!, "in"));
    }
  });
});

describe("S2b item 3: the victim is always chosen, never inferred", () => {
  const opener = base
    .replace("20/11/2026, 21:41 - Mumbai Cyber Cell: Madam,", "20/11/2026, 21:40 - Mumbai Cyber Cell: I have sent ₹1 to verify your number.\n20/11/2026, 21:41 - Mumbai Cyber Cell: Madam,")
    .trimEnd() + "\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 more.\n";

  it("B: with no victimSender, whoever first says they paid is never the victim (no rules payment from the scammer's ₹1)", () => {
    const c = setup(opener, { victim: null });
    expect(c.req.body.victimSender).toBeUndefined();
    expect(identifyVictim(parseChatLines(c.req.body.chat))).toBeUndefined();
    expect(c.chatPays.map((p) => p.amount)).not.toContain("1");
  });

  it("B control: with the victim chosen, the ₹20,000 the model left out is asked", async () => {
    const { inputs } = await steered(opener, (c) => [{ amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] }]);
    expect(amountRows(applyReview(inputs, emptyReviewState()).fields).find((f) => f.value === "20000")).toMatchObject({ undecided: true });
  });
});

describe("S2b item 4: up to 60 payments protected, and a notice above that", () => {
  const many = (k: number) => {
    let raw = base.trimEnd() + "\n";
    for (let i = 0; i < k; i++) raw += `21/11/2026, ${String(10 + Math.floor(i / 6)).padStart(2, "0")}:${String((i % 6) * 10).padStart(2, "0")} - Meera Iyer: I have transferred ₹${1000 + i * 100} for task ${i + 1}.\n`;
    return raw;
  };
  it("D: 26 payments, the model reports 20: all 26 are rows, the 6 it left out are asked", async () => {
    const { c, inputs } = await steered(many(25), (c) => c.chatPays.slice(0, 20).map((p) => ({ amount: p.amount, currency: "INR", sourceIds: p.sourceIds })));
    expect(c.chatPays).toHaveLength(26);
    expect((inputs.x as ExtractionResult).rulePayments).toHaveLength(26);
    const rows = amountRows(applyReview(inputs, emptyReviewState()).fields);
    expect(rows).toHaveLength(26);
    expect(rows.filter((f) => f.undecided)).toHaveLength(6);
    expect(buildBeats(inputs, emptyReviewState()).over).toBe(false);
  });
  it(`more than ${MAX_RULE_PAYMENTS}: the first ${MAX_RULE_PAYMENTS} are rows and the Check screen says so`, async () => {
    const { c, inputs } = await steered(many(MAX_RULE_PAYMENTS), () => []);
    expect(c.chatPays).toHaveLength(MAX_RULE_PAYMENTS);
    expect(c.rules.rulePaymentsOver).toBe(true);
    expect((inputs.x as ExtractionResult).rulePaymentsOver).toBe(true);
    // one row per rules payment (the ₹50,000 one shows the receipt it pairs with), every one asked: the model cited none
    const rows = amountRows(applyReview(inputs, emptyReviewState()).fields).filter((f) => f.payIdx! < MAX_RULE_PAYMENTS);
    expect(rows).toHaveLength(MAX_RULE_PAYMENTS);
    expect(rows.filter((f) => f.undecided)).toHaveLength(MAX_RULE_PAYMENTS - 1);
    expect(buildBeats(inputs, emptyReviewState()).over).toBe(true);
    expect(t.review.overCap).toBe("This chat has more than 60 payments. We checked the first 60; add any others by hand.");
  });
});

describe("S2b item 5: only a verified reference hides a suspect account", () => {
  it("an AI-only row whose refToken is the scammer's account (50100482916375) never removes it from the suspects", () => {
    const c = setup(base);
    const acc = [...c.map].find(([, e]) => e.kind === "ACC" && e.value.includes("50100482916375"))![0];
    const suspectsOf = (pays: ExtractionResult["payments"]) =>
      applyReview(c.inputsOf({ ...c.rules, provider: "gemini", payments: pays, rulePayments: c.chatPays }), emptyReviewState()).fields.filter((f) => f.key === "suspect.account").map((f) => f.value);
    const honest = [{ amount: "50000", currency: "INR" as const, sourceIds: [c.mId("₹50,000 just")] }];
    expect(suspectsOf(honest).some((v) => v.includes("50100482916375"))).toBe(true);
    const steeredPays = [...honest, { amount: "1", currency: "INR" as const, refToken: acc, sourceIds: [c.mId("Verification pending")] }];
    expect(suspectsOf(steeredPays).some((v) => v.includes("50100482916375"))).toBe(true);
  });
});
