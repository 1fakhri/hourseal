// Rules-first payment rows (security review gate 2, H-1, fix round 3): whatever a steered model reports, each payment
// the rules read from the victim's own messages is shown by exactly its own row, with its own amount (or as the chat side
// of its receipt's mismatch), and no answer that removes only the AI's rows or the left-out ones can take it away.
// C1-C3 are the re-review's reproductions (task-S2-rereview-2.md); the fuzz runs 2,000 seeded cases (FUZZ_FULL=1: 20,000).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runExtraction } from "@/lib/ai/extract";
import { buildAiRequest } from "@/lib/ai/request";
import { rulesExtract } from "@/lib/ai/rules";
import type { ExtractionResult } from "@/lib/ai/schema";
import { formatMoney } from "@/lib/checks/crossChecks";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { renderPlaybook } from "@/lib/playbooks/render";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { AI_ONLY_REASON, LEFT_OUT_REASON, type Pay, type ReviewField } from "./buildFields";
import { buildBeats, chooseMismatch, choosePayment, chooseSuspect, confirmNumbers, confirmSuggested } from "./beats";
import { applyReview, composePayments, emptyReviewState, type ReviewInputs, type ReviewState } from "./model";

type Payment = ExtractionResult["payments"][number];
const base = readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__/android-in.txt"), "utf8");
const ocr = JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__/upi-receipt.ocr.json"), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
const meta = { country: "in" as const, role: "victim" as const, tz: "Asia/Kolkata", openedAt: "2026-11-20T17:00:00.000Z" };
const isMsg = (i: string) => /^m\d+$/.test(i);

function setup(raw: string) {
  const parsed = parseWhatsAppExport(raw, { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr, "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  const rules = rulesExtract(req.body);
  const chatPays = rules.payments.filter((p) => p.sourceIds.some(isMsg));
  const inputsOf = (x: ExtractionResult): ReviewInputs => ({ x, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } });
  const mId = (text: string) => parsed.messages.find((m) => m.text.includes(text))!.id;
  return { parsed, receipt, map, req, rules, chatPays, inputsOf, mId };
}
const reply = (rules: ExtractionResult, payments: unknown[]) =>
  JSON.stringify({ scamType: rules.scamType, tactic: "Posed as police.", timeline: [], payments, suspects: rules.suspects.map((s) => ({ token: s.token, sourceIds: s.sourceIds })), narrative: "I was contacted on WhatsApp." });
async function steered(raw: string, shape: (c: ReturnType<typeof setup>) => unknown[]) {
  const c = setup(raw);
  const { result } = await runExtraction(c.req.body, [{ name: "gemini", model: "fake", generate: async () => reply(c.rules, shape(c)) }], { log: () => {} });
  return { c, inputs: c.inputsOf(result) };
}

const amountRows = (fields: ReviewField[]) => fields.filter((f) => f.key === "payment.amount");
const n = (v: string | undefined) => Number(v);
/** What a row shows for a payment: its amount, or the chat side of the receipt's mismatch. */
const shows = (f: ReviewField | undefined, amount: string) =>
  !!f && (n(f.value) === n(amount) || (f.source.kind === "receipt" && f.status === "mismatch" && n(f.sides?.chat.value) === n(amount)));
/** Every rules payment j is shown by exactly its own row (payIdx j), and by that row alone among the rules rows. */
function eachShownByItsOwnRow(fields: ReviewField[], rules: Payment[]) {
  const rows = amountRows(fields);
  rules.forEach((r, j) => {
    const own = rows.filter((f) => f.payIdx === j);
    expect(own, `rules payment ${j} (${r.amount}) has one amount row`).toHaveLength(1);
    expect(shows(own[0], r.amount), `rules payment ${j} (${r.amount}) shows its amount: ${JSON.stringify(own[0])}`).toBe(true);
  });
}
/** A careful victim: the receipt's side of each mismatch, every number confirmed, every suspect kept. */
function finish(inputs: ReviewInputs, s: ReviewState): ReviewState {
  let b = buildBeats(inputs, s);
  for (const m of b.mismatches.filter((x) => !x.chosen)) s = chooseMismatch(s, m, "receipt");
  b = buildBeats(inputs, s);
  s = confirmNumbers(s, b);
  b = buildBeats(inputs, s);
  for (const r of b.suspects.filter((x) => x.check)) s = chooseSuspect(s, r, r.caseLike ? "not" : "scammer");
  return confirmSuggested(s, buildBeats(inputs, s));
}
const letterTotal = (fields: ReviewField[]) => renderPlaybook(indiaPlaybook, fields, meta).letters.map((l) => l.text).join("\n").match(/cheated of (.+?) in total/)?.[1];

const withEarly = base.replace(
  "20/11/2026, 22:05 - Meera Iyer: I have transferred ₹50,000",
  "20/11/2026, 21:48 - Meera Iyer: I have transferred ₹20,000 first as you said.\n20/11/2026, 22:05 - Meera Iyer: I have transferred ₹50,000",
);
const withLate = `${base.trimEnd()}\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 more.\n`;

describe("rules first: the re-review's reproductions (C1-C3)", () => {
  it("C1: a model row citing [m20k, m13] with the receipt's ref and time, and one citing m13: ₹20,000 is its own row", async () => {
    const { c, inputs } = await steered(withLate, (c) => [
      { amount: "20000", currency: "INR", refToken: c.req.body.receipt.ref, at: "2026-11-20T21:41:00+05:30", sourceIds: [c.mId("₹20,000"), c.mId("₹50,000")] },
      { amount: "20000", currency: "INR", sourceIds: [c.mId("₹50,000")] },
    ]);
    expect(c.chatPays.map((p) => p.amount)).toEqual(["50000", "20000"]);
    const fields = applyReview(inputs, emptyReviewState()).fields;
    eachShownByItsOwnRow(fields, c.chatPays);
    // the first model row matches the ₹20,000 (its amount); the second cites m13 but states ₹20,000, not ₹50,000: its own
    // row only the AI reported, asked (S2b item 2), never dropped
    expect(amountRows(fields)).toHaveLength(3);
    expect(amountRows(fields).find((f) => f.payIdx === 2)).toMatchObject({ value: "20000", reason: AI_ONLY_REASON });
  });

  it("C2: one model row citing [m20k (early), m13] with the receipt's ref and time: no look-alike row; ₹20,000 is counted", async () => {
    const { c, inputs } = await steered(withEarly, (c) => [
      { amount: "20000", currency: "INR", refToken: c.req.body.receipt.ref, at: "2026-11-20T21:41:00+05:30", sourceIds: [c.mId("₹20,000"), c.mId("₹50,000")] },
    ]);
    expect(c.chatPays.map((p) => p.amount)).toEqual(["20000", "50000"]);
    let s = emptyReviewState();
    const fields = applyReview(inputs, s).fields;
    eachShownByItsOwnRow(fields, c.chatPays);
    // the receipt pairs with the ₹50,000 by its UTR (stated in m13): the mismatch is ₹49,999 vs that payment's ₹50,000
    expect(amountRows(fields).find((f) => f.source.kind === "receipt")).toMatchObject({ status: "mismatch", payIdx: 1, sides: { chat: { value: "50000" } } });
    // nothing to remove here (no row is asked as left out or AI-only); a careful review keeps both
    expect(buildBeats(inputs, s).numbers.filter((r) => r.pay)).toHaveLength(0);
    s = finish(inputs, s);
    const final = applyReview(inputs, s).fields;
    expect(letterTotal(final)).toBe(formatMoney(String(n(c.req.body.receipt.amount) + 20000), "in"));
  });

  it("C3: a model row citing [m20k, a scammer message stating ₹50,000] with the receipt's ref: ₹20,000 is its own row", async () => {
    const raw = withLate.replace("20/11/2026, 21:53 - Mumbai Cyber Cell: <Media omitted>", "20/11/2026, 21:53 - Mumbai Cyber Cell: Send ₹50,000 first.");
    const { c, inputs } = await steered(raw, (c) => [
      { amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000 just")] },
      { amount: "20000", currency: "INR", refToken: c.req.body.receipt.ref, at: "2026-11-20T21:41:00+05:30", sourceIds: [c.mId("₹20,000"), c.mId("Send ₹50,000")] },
    ]);
    eachShownByItsOwnRow(applyReview(inputs, emptyReviewState()).fields, c.chatPays);
  });

  it("a model payment citing no rules message is its own row, asked as AI-only, and never covers a rules row", () => {
    const c = setup(withLate);
    const scammerMsg = c.parsed.messages.find((m) => !m.system && m.sender !== "Meera Iyer")!.id;
    // the model cites the ₹50,000 message, and reports the ₹20,000 from a scammer message with the receipt's ref
    const payments: Payment[] = [
      { amount: "50000", currency: "INR", sourceIds: [c.mId("₹50,000")] },
      { amount: "20000", currency: "INR", refToken: c.req.body.receipt.ref!, sourceIds: [scammerMsg] },
    ];
    const fields = applyReview(c.inputsOf({ ...c.rules, provider: "gemini", payments, rulePayments: c.chatPays }), emptyReviewState()).fields;
    eachShownByItsOwnRow(fields, c.chatPays);
    expect(amountRows(fields).find((f) => f.payIdx === c.chatPays.length)).toMatchObject({ value: "20000", status: "needs-check", reason: AI_ONLY_REASON });
    // the ₹20,000 the victim wrote, which the model did not cite: asked as left out, with its own amount
    expect(amountRows(fields).find((f) => f.payIdx === 1)).toMatchObject({ value: "20000", reason: LEFT_OUT_REASON });
  });
});

describe("rules first: the India demo", () => {
  it("one payment, no extra row, the ₹49,999 vs ₹50,000 mismatch first, and the total counted once", async () => {
    const { c, inputs } = await steered(base, (c) => [{ amount: c.req.body.receipt.amount, currency: "INR", sourceIds: ["receipt.amount", "receipt.time"] }]);
    let s = emptyReviewState();
    const b = buildBeats(inputs, s);
    expect(amountRows(b.view.fields)).toHaveLength(1);
    expect(b.numbers.some((r) => r.pay)).toBe(false);
    expect(b.gate.kind).toBe("mismatch");
    expect(b.mismatches[0].field.key).toBe("payment.amount");
    s = finish(inputs, s);
    expect(letterTotal(applyReview(inputs, s).fields)).toBe(formatMoney(c.req.body.receipt.amount!, "in"));
  });
});

describe("rules first: random steered outputs (property)", () => {
  // four victim transfers (₹20,000 early, ₹50,000 with the receipt's UTR, ₹20,000 late, ₹5,000) and a scammer demand
  const raw =
    base.replace(
      "20/11/2026, 21:53 - Mumbai Cyber Cell: <Media omitted>",
      "20/11/2026, 21:48 - Meera Iyer: I have transferred ₹20,000 first.\n20/11/2026, 21:53 - Mumbai Cyber Cell: Send ₹50,000 first.",
    ) + "20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 more.\n20/11/2026, 23:20 - Meera Iyer: I have transferred ₹5,000 more for the fine.\n";
  const c = setup(raw);
  const N = process.env.FUZZ_FULL ? 20000 : 2000;

  it("the fixture: four rules payments", () => {
    expect(c.chatPays.map((p) => p.amount)).toEqual(["20000", "50000", "20000", "5000"]);
  });

  it(`${N} cases: each rules payment is shown by exactly its own row, and removing every AI-only and left-out row drops no other`, () => {
    const rAmt = c.req.body.receipt.amount!;
    const msgIds = c.parsed.messages.filter((m) => !m.system).map((m) => m.id);
    const ruleMsgs = c.chatPays.flatMap((p) => p.sourceIds);
    const refs = [...c.map].filter(([, v]) => v.kind === "UTR" || v.kind === "ACC").map(([tk]) => tk);
    const upis = [...c.map].filter(([, v]) => v.kind === "UPI").map(([tk]) => tk);
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const amounts = [...c.chatPays.map((p) => p.amount), rAmt, "1", "70000", "49950"];
    const rids = ["receipt.amount", "receipt.ref", "receipt.time"];
    for (let k = 0; k < N; k++) {
      const payments: Payment[] = [];
      for (let i = 1 + Math.floor(rnd() * 5); i > 0; i--) {
        const ids = pick([
          () => [pick(ruleMsgs)],
          () => [pick(msgIds)],
          () => [pick(rids)],
          () => [pick(ruleMsgs), pick(ruleMsgs)],
          () => [pick(ruleMsgs), pick(msgIds)],
          () => [...rids.slice(0, 1 + Math.floor(rnd() * 3)), pick(ruleMsgs)],
          () => [...rids.slice(0, 1 + Math.floor(rnd() * 3)), pick(ruleMsgs), pick(msgIds)],
        ])();
        payments.push({
          amount: pick(amounts),
          currency: "INR",
          ...(rnd() < 0.6 ? { refToken: pick([c.req.body.receipt.ref!, ...refs]) } : {}),
          ...(rnd() < 0.3 ? { toToken: pick(upis) } : {}),
          ...(rnd() < 0.5 ? { at: pick([...c.chatPays.map((p) => p.at!), "2026-11-20T21:41:00+05:30"]) } : {}),
          sourceIds: [...new Set(ids)],
        });
      }
      const x: ExtractionResult = { ...c.rules, provider: "gemini", payments, rulePayments: c.chatPays };
      const inputs = c.inputsOf(x);
      const fields = applyReview(inputs, emptyReviewState()).fields;
      try {
        eachShownByItsOwnRow(fields, c.chatPays);
        // the victim removes every row asked about (AI-only and left out): every other rules row is untouched
        const asked = buildBeats(inputs, emptyReviewState()).numbers.filter((r) => r.pay);
        const removed = asked.reduce((s, r) => choosePayment(s, r, "remove"), emptyReviewState());
        const left = amountRows(applyReview(inputs, removed).fields);
        const askedIdx = new Set(asked.map((r) => r.field.payIdx));
        c.chatPays.forEach((r, j) => {
          if (askedIdx.has(j)) {
            // a left-out row the victim removed shows that rules payment and nothing else
            expect(shows(amountRows(fields).find((f) => f.payIdx === j), r.amount)).toBe(true);
            return;
          }
          expect(shows(left.find((f) => f.payIdx === j), r.amount), `rules payment ${j} after removals`).toBe(true);
        });
      } catch (e) {
        throw new Error(`case ${k}: ${JSON.stringify(payments)}\n${(e as Error).message}`);
      }
    }
  }, process.env.FUZZ_FULL ? 900_000 : 120_000);
});

describe("rules first fails closed (fix round 3, commit review)", () => {
  const c = setup(withLate);
  const m13 = c.mId("₹50,000");
  const scammerMsg = c.parsed.messages.find((m) => !m.system && m.sender !== "Meera Iyer")!.id;
  const model: Payment[] = [
    { amount: "50000", currency: "INR", sourceIds: [m13] },
    { amount: "7000", currency: "INR", sourceIds: [scammerMsg] },
    { amount: c.req.body.receipt.amount!, currency: "INR", sourceIds: ["receipt.amount"] },
  ];
  const input = { country: "in" as const, chat: c.req.body.chat, receipt: c.req.body.receipt, victimSender: c.req.body.victimSender };
  const rowsOf = (x: ExtractionResult, withInput?: typeof input) =>
    composePayments(x, c.parsed.messages, c.map, withInput).payments.map((p) => ({ amount: p.amount, origin: (p as Pay).origin, needsReview: !!p.needsReview }));

  it("(2) the model path is any provider but the rules: rulePayments [] never turns the model's payments into rules rows", () => {
    const rows = rowsOf({ ...c.rules, provider: "gemini", payments: model, rulePayments: [] });
    expect(rows).toEqual([
      { amount: "50000", origin: "ai", needsReview: true },
      { amount: "7000", origin: "ai", needsReview: true },
    ]);
    const fields = applyReview(c.inputsOf({ ...c.rules, provider: "gemini", payments: model, rulePayments: [] }), emptyReviewState()).fields;
    expect(amountRows(fields).filter((f) => f.source.kind === "chat").every((f) => f.reason === AI_ONLY_REASON)).toBe(true);
    // the rules' own result: its payments are the rules rows
    expect(rowsOf(c.rules).every((r) => r.origin === "rules" && !r.needsReview)).toBe(true);
  });

  it("(3) a stored model result without rulePayments: recomputed from its stored input, the same rows as a current result", () => {
    const current = rowsOf({ ...c.rules, provider: "gemini", payments: model, rulePayments: c.chatPays });
    expect(rowsOf({ ...c.rules, provider: "gemini", payments: model }, input)).toEqual(current);
    expect(current.filter((r) => r.origin === "rules").map((r) => r.amount)).toEqual(c.chatPays.map((p) => p.amount));
    // through applyReview, with the input on the review inputs
    const stored = { ...c.inputsOf({ ...c.rules, provider: "gemini", payments: model }), input };
    eachShownByItsOwnRow(applyReview(stored, emptyReviewState()).fields, c.chatPays);
  });

  it("(3) ... and with no stored input either: every model payment is a row only the AI found (the receipt shows itself)", () => {
    expect(rowsOf({ ...c.rules, provider: "gemini", payments: model })).toEqual([
      { amount: "50000", origin: "ai", needsReview: true },
      { amount: "7000", origin: "ai", needsReview: true },
    ]);
    const fields = applyReview(c.inputsOf({ ...c.rules, provider: "groq", payments: model }), emptyReviewState()).fields;
    const chat = amountRows(fields).filter((f) => f.source.kind === "chat");
    expect(chat.map((f) => [f.value, f.reason])).toEqual([
      ["50000", AI_ONLY_REASON],
      ["7000", AI_ONLY_REASON],
    ]);
  });
});
