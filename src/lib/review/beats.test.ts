// The Check screen's three beats (F4): the mismatch decision, the numbers from the receipt, and who you paid.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { BLANK } from "@/lib/playbooks/render";
import { runExtraction } from "@/lib/ai/extract";
import { ModelOutput, SCAM_TYPES, type ExtractionResult } from "@/lib/ai/schema";
import { formatMoney } from "@/lib/checks/crossChecks";
import { formatAmount } from "@/lib/case/format";
import { t } from "@/i18n";
import { CASE_LIKE_REASON, LEFT_OUT_REASON, SCAM_TYPE_REASON, type ReviewField } from "./buildFields";
type Payment = ExtractionResult["payments"][number];
import { applyReview, emptyReviewState, normalizeReviewState, overrideFor, reportGate, stableKey, type ReviewInputs, type ReviewState } from "./model";
import {
  gapLine,
  applyEdit,
  buildBeats,
  chooseAmount,
  chooseMismatch,
  choosePayment,
  chooseSuspect,
  clearMismatch,
  confirmNumbers,
  confirmSuggested,
  leaveStoryOut,
  readStory,
  storyGate,
  typeMismatch,
  choiceWording,
  numberGroups,
  undoNumbers,
  waitReason,
} from "./beats";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
const meta = (country: "in" | "id", tz: string) => ({ country, role: "victim" as const, tz, openedAt: "2026-11-20T17:00:00.000Z" });

/** A rules output standing in for a model's result, as runExtraction returns one (rulePayments always set). */
const asModel = (r: ExtractionResult, provider: "rules" | "gemini"): ExtractionResult =>
  provider === "rules" ? r : { ...r, provider, rulePayments: r.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i))) };

/** The device pipeline end to end; `provider` stands in for a model run (the rules output with the model's label). */
function india(provider: "rules" | "gemini" = "gemini"): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  const x = asModel(rulesExtract(req.body), provider);
  return { x, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
}
// the victim is always chosen before extraction (S2b item 3)
function indonesia(victim: string = "Dewi Lestari"): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-id.txt"), { tz: "Asia/Jakarta" });
  const r1 = parseReceipt(ocr("bca-receipt.ocr.json"), "ID");
  const r2 = parseReceipt(ocr("bca-receipt-2.ocr.json"), "ID");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [r1, r2], victim, map });
  return {
    x: asModel(rulesExtract(req.body), "gemini"),
    receipts: [
      { fileId: "r1", fields: r1 },
      { fileId: "r2", fields: r2 },
    ],
    map,
    opts: { tz: "Asia/Jakarta", country: "id", messages: parsed.messages },
  };
}

/** Every beat answered the way a careful user would: the receipt's amount (offered first where the amount is asked), the
 *  numbers confirmed, the case number not theirs. */
function finish(inputs: ReviewInputs, s: ReviewState = emptyReviewState()): ReviewState {
  s = answerAmounts(inputs, s);
  let b = buildBeats(inputs, s);
  for (const m of b.mismatches.filter((x) => !x.chosen)) s = chooseMismatch(s, m, "receipt");
  b = buildBeats(inputs, s);
  s = confirmNumbers(s, b);
  b = buildBeats(inputs, s);
  for (const r of b.suspects.filter((x) => x.check)) s = chooseSuspect(s, r, r.caseLike ? "not" : "scammer");
  return confirmSuggested(s, buildBeats(inputs, s));
}

/** "How much did you send here?" answered with the first choice: the receipt's amount when one backs the row (the
 *  Indonesia demo's amountless "Sudah saya transfer.", re-check X1). */
function answerAmounts(inputs: ReviewInputs, s: ReviewState): ReviewState {
  for (const r of buildBeats(inputs, s).numbers.filter((x) => x.ask && x.ask.chosen === null && !x.ask.removed)) s = chooseAmount(s, r, r.ask!.choices[0]);
  return s;
}

describe("grouping into beats", () => {
  it("India: the amount and time mismatches are beat 1 with both sides; the receipt's numbers are beat 2; the chat's identifiers are beat 3", () => {
    const b = buildBeats(india(), emptyReviewState());
    // this fixture's chat also states the payment 24 minutes after the receipt time: two mismatches, one at a time
    expect(b.mismatches.map((m) => m.kind)).toEqual(["amount", "time"]);
    expect(b.mismatches[1]).toMatchObject({ receipt: { value: "2026-11-20T21:41:00+05:30" }, chat: { source: { kind: "chat" } } });
    const m = b.mismatches[0];
    expect(m.kind).toBe("amount");
    expect(m.receipt.value).toBe("49999.00");
    expect(m.receipt.source).toMatchObject({ kind: "receipt", fileId: "r1" });
    expect(Number(m.chat.value)).toBe(50000);
    // the chat side points at the message that asks for ₹50,000, so the screen can ring it
    expect(m.chat.source.kind).toBe("chat");
    const msg = india().opts.messages!.find((x) => m.chat.source.kind === "chat" && x.id === m.chat.source.messageId)!;
    expect(msg.text).toMatch(/50,?000/);
    expect(m.chosen).toBeNull();

    const numbers = b.numbers.map((r) => r.field.key);
    expect(numbers).toEqual(expect.arrayContaining(["payment.ref", "victim.account", "victim.bank", "suspect.upi", "suspect.name"]));
    expect(numbers).not.toContain("payment.amount"); // it is a mismatch
    expect(numbers).not.toContain("payment.time");
    expect(b.numbers.find((r) => r.field.key === "suspect.upi")!.field.value).toBe("secure.helpdesk.mh@okaxis"); // the payee on the receipt
    for (const r of b.numbers) expect(r.field.source.kind === "receipt" || r.field.key === "victim.bank").toBe(true);
    expect(b.allFromReceipt).toBe(true);

    const suspects = b.suspects.map((r) => r.field.value);
    expect(suspects).toEqual(expect.arrayContaining(["rbi.safecustody@oksbi", "50100482916375"]));
    expect(suspects).not.toContain("secure.helpdesk.mh@okaxis"); // in beat 2, never asked "remove it?"
    // the UPI ID the chat says was paid differs from the receipt's payee: asked plainly in beat 3, not a number choice
    expect(b.suspects.find((r) => r.field.value === "rbi.safecustody@oksbi")).toMatchObject({
      check: true,
      question: "Your receipt shows the money went to secure.helpdesk.mh@okaxis. Is this one the scammer's too?",
    });
    // the story, chronology and scam type are not on the Check screen any more (they are read on the report)
    const all = [...b.numbers.map((r) => r.field.key), ...b.suspects.map((r) => r.field.key)];
    for (const k of ["scam.narrative", "scam.timeline", "scam.type", "receipt.dropped"]) expect(all).not.toContain(k);
    expect(b.steps.map((s) => s.id)).toEqual(["mismatch", "numbers", "suspects"]);
  });

  it("no mismatch: two steps, numbers first", () => {
    const inputs = india();
    const view = applyReview(inputs, emptyReviewState());
    let s = emptyReviewState();
    for (const [key, value] of [["payment.amount", "50000"], ["payment.time", "20 Nov 2026, 10:05 PM"]]) {
      const f = view.fields.find((x) => x.key === key)!;
      s = applyEdit(s, overrideFor(f, value === "50000" ? value : "2026-11-20T22:05:00+05:30", view)!, stableKey(f, view));
    }
    const b = buildBeats(inputs, s);
    expect(b.mismatches).toHaveLength(0);
    expect(b.steps.map((x) => x.id)).toEqual(["numbers", "suspects"]);
  });
});

describe("gating", () => {
  it("each beat gates in order; the story and chronology do not gate the Check screen", () => {
    const inputs = india();
    let s = emptyReviewState();
    let b = buildBeats(inputs, s);
    expect(b.ready).toBe(false);
    expect(b.gate).toMatchObject({ kind: "mismatch", n: 2 });
    s = chooseMismatch(s, b.mismatches[0], "receipt");
    b = buildBeats(inputs, s);
    expect(b.gate).toMatchObject({ kind: "mismatch", n: 1 });
    s = chooseMismatch(s, b.mismatches[1], "chat");
    b = buildBeats(inputs, s);
    expect(b.done.mismatch).toBe(true);
    expect(b.gate.kind).toBe("numbers");
    s = confirmNumbers(s, b);
    b = buildBeats(inputs, s);
    expect(b.done.numbers).toBe(true);
    expect(b.gate.kind).toBe("suspects");
    s = finish(inputs, s);
    b = buildBeats(inputs, s);
    expect(b.done).toEqual({ mismatch: true, numbers: true, suspects: true });
    expect(b.ready).toBe(true);
    expect(b.gate.kind).toBeNull();
    // the beats agree with the field-level gate: every number confirmed, nothing undecided; only the two texts wait
    const view = applyReview(inputs, s);
    expect(reportGate(view)).toMatchObject({ undecided: 0, toRead: 2, unconfirmed: 2 });
  });
});

describe("flagged numbers are not called a match (F4 M3)", () => {
  it("a flagged row makes the beat the mixed one; with none flagged it is still 'These match your receipt'", () => {
    const id = buildBeats(indonesia(), emptyReviewState());
    // the amountless "Sudah saya transfer." asks how much (re-check X1)
    expect(id.numbers.filter((x) => x.flagged).map((x) => x.field.key)).toEqual(["payment.amount"]);
    expect(id.allFromReceipt).toBe(false);
    expect(buildBeats(india(), emptyReviewState()).allFromReceipt).toBe(true);
  });
});

describe("numberGroups: each transfer's paid-to details stay with it (P2 review I3)", () => {
  it("Indonesia: every row of a transfer, paid-to rows included, comes from that transfer's own receipt", () => {
    const b = buildBeats(indonesia(), emptyReviewState());
    const g = numberGroups(b.numbers);
    expect(g.transfers).toHaveLength(2);
    const fileOf = (x: (typeof b.numbers)[number]) => (x.field.source.kind === "receipt" ? x.field.source.fileId : x.field.sides?.receipt.source.kind === "receipt" ? x.field.sides.receipt.source.fileId : undefined);
    for (const t of g.transfers) {
      const files = new Set(t.rows.map(fileOf).filter(Boolean));
      expect(files.size).toBe(1);
      // the account, bank and name the money went to are in the transfer's own group
      expect(t.rows.some((x) => x.field.key === "suspect.account")).toBe(true);
    }
    expect(g.transfers[0].rows.map(fileOf)[0]).not.toBe(g.transfers[1].rows.map(fileOf)[0]);
    // nothing read from a receipt is left to pair across transfers
    expect(g.rest.filter((x) => fileOf(x))).toEqual([]);
  });
  it("one transfer: no groups, every row in the rest", () => {
    const b = buildBeats(india(), emptyReviewState());
    expect(numberGroups(b.numbers)).toEqual({ transfers: [], rest: b.numbers });
  });
});

describe("the primary always says why it waits", () => {
  it("names the open beat, and still gives a reason when every beat is done but a field is not", () => {
    const inputs = india();
    let s = emptyReviewState();
    let b = buildBeats(inputs, s);
    expect(waitReason(b)).toBe("Choose which one is right for 2 details first.");
    s = finish(inputs);
    b = buildBeats(inputs, s);
    expect(b.ready).toBe(true);
    expect(waitReason(b)).toBe("");
    // every beat done, yet the field-level gate still waits (an answer the beats don't show): never a silent disabled button
    expect(waitReason({ ...b, ready: false, gate: { kind: null, n: 0 } })).toBe("Something above still needs your answer. Look for a highlighted row.");
  });
});

describe("the mismatch choice", () => {
  it("receipt: the receipt's amount goes in the report, with what the chat said kept as a note", () => {
    const inputs = india();
    const s = finish(inputs);
    const amount = applyReview(inputs, s).fields.find((f) => f.key === "payment.amount")!;
    expect(amount).toMatchObject({ value: "49999.00", chose: "receipt", confirmed: true });
    expect(Number(amount.sides!.chat.value)).toBe(50000);
    expect(buildBeats(inputs, s).mismatches[0].chosen).toBe("receipt");
    const text = renderPlaybook(indiaPlaybook, applyReview(inputs, s).fields, meta("in", "Asia/Kolkata")).callCard!.lines.map((l) => l.text).join("\n");
    expect(text).toContain("₹49,999");
  });

  it("chat: the chat's amount goes in the report; the receipt stays the source of the payment; undo asks again", () => {
    const inputs = india();
    let s = emptyReviewState();
    s = chooseMismatch(s, buildBeats(inputs, s).mismatches[0], "chat");
    const amount = applyReview(inputs, s).fields.find((f) => f.key === "payment.amount")!;
    expect(Number(amount.value)).toBe(50000);
    expect(amount).toMatchObject({ chose: "chat", confirmed: true, source: { kind: "receipt", fileId: "r1" } });
    expect(amount.sides!.receipt.value).toBe("49999.00");
    s = finish(inputs, s);
    const text = renderPlaybook(indiaPlaybook, applyReview(inputs, s).fields, meta("in", "Asia/Kolkata")).callCard!.lines.map((l) => l.text).join("\n");
    expect(text).toContain("₹50,000");
    s = clearMismatch(s, buildBeats(inputs, s).mismatches[0]);
    expect(buildBeats(inputs, s).mismatches[0].chosen).toBeNull();
    expect(applyReview(inputs, s).fields.find((f) => f.key === "payment.amount")).toMatchObject({ value: "49999.00", confirmed: false });
  });

  it("editing a mismatched value (neither side is right) drops the choice and re-runs the checks", () => {
    const inputs = india();
    let s = chooseMismatch(emptyReviewState(), buildBeats(inputs, emptyReviewState()).mismatches[0], "chat");
    const view = applyReview(inputs, s);
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    s = applyEdit(s, overrideFor(f, "45000", view)!, stableKey(f, view));
    expect(s.choices).toEqual({});
    const b = buildBeats(inputs, s);
    // 45,000 still differs from the chat's 50,000
    expect(b.mismatches.find((m) => m.kind === "amount")).toMatchObject({ chosen: null, receipt: { value: "45000" } });
  });
});

describe("Neither is right (F4 M8)", () => {
  it("a typed value is the user's own: marked typed, chosen in one step, never called the receipt's", () => {
    const inputs = india();
    const m = buildBeats(inputs, emptyReviewState()).mismatches[0];
    expect(m.typed).toBeNull();
    const view = applyReview(inputs, emptyReviewState());
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    const s = typeMismatch(emptyReviewState(), overrideFor(f, "45000", view)!, m);
    const after = buildBeats(inputs, s).mismatches.find((x) => x.kind === "amount")!;
    expect(after).toMatchObject({ typed: "receipt", chosen: "receipt", receipt: { value: "45000" } });
    expect(applyReview(inputs, s).fields.find((x) => x.key === "payment.amount")).toMatchObject({ value: "45000", confirmed: true });
  });
});

describe("a value the receipt does not show stays visible (UI gate 2, M15; corrected receipts per the residual M15 ruling)", () => {
  const receiptAmount = (inputs: ReviewInputs) => inputs.receipts[0].fields.amount!.value;
  it("the receipt's own amount when the chat's is used; nothing when the receipt's, or the user's correction of it, is", () => {
    const inputs = india();
    const m = buildBeats(inputs, emptyReviewState()).mismatches.find((x) => x.kind === "amount")!;
    expect(m.differs).toBeUndefined(); // not settled yet: the mismatch itself is the question
    const chat = buildBeats(inputs, chooseMismatch(emptyReviewState(), m, "chat")).mismatches.find((x) => x.kind === "amount")!;
    expect(Number(chat.differs)).toBe(Number(receiptAmount(inputs)));
    expect(gapLine(chat, "in", "Asia/Kolkata")).toBe(
      `The amount differs from your receipt. You used ${formatAmount(chat.field.value, "in")} and your receipt says ${formatAmount(chat.differs!, "in")}. Your report says so.`,
    );
    expect(buildBeats(inputs, chooseMismatch(emptyReviewState(), m, "receipt")).mismatches.find((x) => x.kind === "amount")!.differs).toBeUndefined();
    // typed over the receipt's side: the user's correction is the receipt's value now, so there is no gap (final review
    // residual M15 reverses UI gate 2's "the OCR reading still shows"; the receipt image stays in the pack)
    const view = applyReview(inputs, emptyReviewState());
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    const typed = buildBeats(inputs, typeMismatch(emptyReviewState(), overrideFor(f, "45000", view)!, m)).mismatches.find((x) => x.kind === "amount")!;
    expect(typed.differs).toBeUndefined();
  });
});

describe("choiceWording: a typed value is always the user's own (P2 review I2)", () => {
  it("names the typed side whether it was used or set aside", () => {
    expect(choiceWording("receipt", null)).toBe("receipt");
    expect(choiceWording("chat", null)).toBe("chat");
    expect(choiceWording("receipt", "receipt")).toBe("typedOverChat");
    expect(choiceWording("chat", "chat")).toBe("typedOverReceipt");
    expect(choiceWording("chat", "receipt")).toBe("chatOverTyped");
    expect(choiceWording("receipt", "chat")).toBe("receiptOverTyped");
  });
});

describe("the group confirm", () => {
  it("marks every number in the group as confirmed by the user; nothing reads as confirmed before it", () => {
    const inputs = india();
    const s0 = buildBeats(inputs, emptyReviewState()).mismatches.reduce((acc, m) => chooseMismatch(acc, m, "receipt"), emptyReviewState());
    const before = buildBeats(inputs, s0);
    // the time starts "confirmed" in the field model (it is not a number to type), but not by the user
    expect(before.numbers.every((r) => !r.confirmed)).toBe(true);
    const s = confirmNumbers(s0, before);
    const view = applyReview(inputs, s);
    for (const r of before.numbers.filter((x) => x.field.value.trim())) expect(s.confirmed).toContain(stableKey(r.field, view));
    expect(buildBeats(inputs, s).numbers.filter((r) => r.field.value.trim()).every((r) => r.confirmed)).toBe(true);
    // undo takes the group back
    expect(buildBeats(inputs, undoNumbers(s, buildBeats(inputs, s))).done.numbers).toBe(false);
  });

  it("a fixed number needs the group confirm again", () => {
    const inputs = india();
    let s = finish(inputs);
    const view = applyReview(inputs, s);
    const acc = view.fields.find((f) => f.key === "victim.account")!;
    s = applyEdit(s, overrideFor(acc, "XXXX4822", view)!, stableKey(acc, view));
    const b = buildBeats(inputs, s);
    expect(b.done.numbers).toBe(false);
    expect(b.numbers.find((r) => r.field.key === "victim.account")).toMatchObject({ confirmed: false, edited: true, field: { value: "XXXX4822" } });
  });
});

describe("beat membership", () => {
  it("is decided once: a receipt payee the AI was unsure about stays in beat 3 after it is answered, never in both", () => {
    const base = india();
    const payee = [...base.map].find(([, v]) => v.value === "secure.helpdesk.mh@okaxis")![0];
    const inputs = { ...base, x: { ...base.x, suspects: base.x.suspects.map((s) => (s.token === payee ? { ...s, needsReview: true as const } : s)) } };
    const where = (b: ReturnType<typeof buildBeats>) => ({
      numbers: b.numbers.filter((r) => r.field.value === "secure.helpdesk.mh@okaxis").length,
      suspects: b.suspects.filter((r) => r.field.value === "secure.helpdesk.mh@okaxis").length,
    });
    let s = emptyReviewState();
    let b = buildBeats(inputs, s);
    expect(where(b)).toEqual({ numbers: 0, suspects: 1 });
    const count = b.numbers.length;
    s = chooseSuspect(s, b.suspects.find((r) => r.field.value === "secure.helpdesk.mh@okaxis")!, "scammer");
    b = buildBeats(inputs, s);
    expect(where(b)).toEqual({ numbers: 0, suspects: 1 });
    expect(b.numbers.length).toBe(count);
    // undoing the numbers never touches a suspect's answer
    s = finish(inputs, s);
    const key = buildBeats(inputs, s).suspects.find((r) => r.field.value === "secure.helpdesk.mh@okaxis")!.key;
    s = undoNumbers(s, buildBeats(inputs, s));
    expect(s.confirmed).toContain(key);
    expect(buildBeats(inputs, s).suspects.find((r) => r.field.value === "secure.helpdesk.mh@okaxis")!.choice).toBe("scammer");
    // and a removed one stays in beat 3 as "not", not in beat 2
    s = chooseSuspect(s, buildBeats(inputs, s).suspects.find((r) => r.field.value === "secure.helpdesk.mh@okaxis")!, "not");
    expect(where(buildBeats(inputs, s))).toEqual({ numbers: 0, suspects: 1 });
  });
});

describe("suspect choices", () => {
  it("nobody but the user excludes a suspect; Not the scammer's removes it from the report and stays listed to undo", () => {
    const inputs = india();
    const b0 = buildBeats(inputs, emptyReviewState());
    expect(b0.suspects.every((r) => r.choice === null)).toBe(true); // nothing is pre-decided, in either direction
    const row = b0.suspects.find((r) => r.field.value === "rbi.safecustody@oksbi")!;
    let s = chooseSuspect(emptyReviewState(), row, "not");
    expect(applyReview(inputs, s).fields.some((f) => f.value === "rbi.safecustody@oksbi")).toBe(false);
    const after = buildBeats(inputs, s).suspects.find((r) => r.field.value === "rbi.safecustody@oksbi")!;
    expect(after.choice).toBe("not");
    s = chooseSuspect(s, after, "scammer");
    expect(s.removed).toEqual([]);
    expect(applyReview(inputs, s).fields.find((f) => f.value === "rbi.safecustody@oksbi")?.confirmed).toBe(true);
    expect(buildBeats(inputs, s).suspects.find((r) => r.field.value === "rbi.safecustody@oksbi")!.choice).toBe("scammer");
  });

  it("the group confirm marks only the suggested rows as the scammer's; Check this rows wait for their own answer", () => {
    const base = indonesia();
    // one suspect someone was unsure of (needsReview): a Check this row
    const inputs = { ...base, x: { ...base.x, suspects: base.x.suspects.map((x, i) => (i === 0 ? { ...x, needsReview: true as const } : x)) } };
    let s = answerAmounts(inputs, emptyReviewState());
    let b = buildBeats(inputs, s);
    for (const m of b.mismatches) s = chooseMismatch(s, m, "receipt");
    s = confirmNumbers(s, buildBeats(inputs, s));
    b = buildBeats(inputs, s);
    const check = b.suspects.filter((r) => r.check);
    expect(check.length).toBeGreaterThan(0);
    s = confirmSuggested(s, b);
    b = buildBeats(inputs, s);
    expect(b.suspects.filter((r) => !r.check).every((r) => r.choice === "scammer")).toBe(true);
    expect(b.suspects.filter((r) => r.check).every((r) => r.choice === null)).toBe(true);
    expect(b.done.suspects).toBe(false);
    for (const r of b.suspects.filter((x) => x.check)) s = chooseSuspect(s, r, "not");
    expect(buildBeats(inputs, s).ready).toBe(true);
  });

  it("rules-only and unsure suspects are pre-marked Check this, each with exactly one question", () => {
    const b = buildBeats(india(), emptyReviewState());
    for (const r of b.suspects) {
      if (r.check) expect(typeof r.question).toBe("string");
      else expect(r.question).toBeUndefined();
    }
  });
});

describe("case-like numbers", () => {
  it("an FIR number nobody paid is Check this, worded as a possible case number, with the suggestion pointing to Not the scammer's", () => {
    const b = buildBeats(india(), emptyReviewState());
    const fir = b.suspects.find((r) => r.field.value.includes("11842"))!;
    expect(fir).toMatchObject({ check: true, caseLike: true, question: CASE_LIKE_REASON, suggest: "not", choice: null });
    // a suggestion only: the group confirm does not decide it either way
    const s = confirmSuggested(emptyReviewState(), b);
    expect(buildBeats(india(), s).suspects.find((r) => r.field.value.includes("11842"))!.choice).toBeNull();
  });
});

describe("rules fallback (AI unavailable)", () => {
  it("is flagged, tags the receipt numbers as filled from the receipt, and asks for the user's words, not a read of the rules' quotes", () => {
    const inputs = india("rules");
    const b = buildBeats(inputs, emptyReviewState());
    expect(b.rules).toBe(true);
    expect(b.numbers.filter((r) => r.field.source.kind === "receipt").every((r) => r.filled)).toBe(true);
    let s = finish(inputs);
    s = readStory(s, applyReview(inputs, s), { rules: true });
    const g = storyGate(indiaPlaybook, applyReview(inputs, s).fields);
    expect(g.pending.map((f) => f.key)).toEqual(["scam.narrative"]); // the chronology was read; the story waits for the user's words
    expect(g.blockedLetters.has("bank-letter")).toBe(true); // only the letter that carries it waits
    const story = applyReview(inputs, s).fields.find((f) => f.key === "scam.narrative")!;
    s = applyEdit(s, overrideFor(story, "It started when a man said he was from the CBI.", applyReview(inputs, s))!, "scam.narrative");
    expect(storyGate(indiaPlaybook, applyReview(inputs, s).fields)).toMatchObject({ pending: [], blockedLetters: new Set() });
  });

  it("the story can be left out for now: nothing waits on it, and the letter leaves the section out (no blank, no need)", () => {
    const inputs = india("rules");
    let s = finish(inputs);
    s = readStory(s, applyReview(inputs, s), { rules: true });
    s = leaveStoryOut(s, applyReview(inputs, s));
    const fields = applyReview(inputs, s).fields;
    expect(fields.find((f) => f.key === "scam.narrative")).toMatchObject({ value: "", confirmed: true });
    expect(storyGate(indiaPlaybook, fields)).toMatchObject({ pending: [], blockedLetters: new Set() });
    const pb = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata"));
    const letter = pb.letters[0];
    expect(letter.text).not.toContain("What happened");
    expect(letter.text).toContain("Sequence of events:"); // the read chronology stays
    expect(letter.text).not.toMatch(/\n\n\n/); // no hole where the section was
    expect(letter.needs).not.toContain("what happened");
    expect(letter.text.split("\n").filter((l) => l.trim() === BLANK)).toEqual([]);
    // the portal's Description says the user left it out (not "we didn't find this", not "read it first")
    const desc = pb.forms[0].steps.flatMap((x) => x.fields).find((f) => f.label === "Description")!;
    expect(desc).toMatchObject({ missing: true, value: "", leftOut: true });
    expect(desc.unread).toBeUndefined();
  });

  it("with the AI, a fully worded story is offered for reading", () => {
    expect(buildBeats(india(), emptyReviewState()).rules).toBe(false);
  });
});

describe("story at the report", () => {
  it("one tap reads the story and the chronology; letters that carry them are blocked until then", () => {
    const inputs = india();
    let s = finish(inputs);
    let g = storyGate(indiaPlaybook, applyReview(inputs, s).fields);
    expect(g.pending.map((f) => f.key).sort()).toEqual(["scam.narrative", "scam.timeline"]);
    expect([...g.blockedLetters]).toEqual(["bank-letter"]);
    // the portal's Description says why it is empty: the story is waiting to be read, not missing
    const unreadDesc = renderPlaybook(indiaPlaybook, applyReview(inputs, s).fields, meta("in", "Asia/Kolkata")).forms[0].steps.flatMap((x) => x.fields).find((f) => f.label === "Description")!;
    expect(unreadDesc).toMatchObject({ missing: true, value: "", unread: true });
    s = readStory(s, applyReview(inputs, s), { rules: false });
    g = storyGate(indiaPlaybook, applyReview(inputs, s).fields);
    expect(g.pending).toEqual([]);
    expect(g.blockedLetters.size).toBe(0);
    const letter = renderPlaybook(indiaPlaybook, applyReview(inputs, s).fields, meta("in", "Asia/Kolkata")).letters[0].text;
    const description = renderPlaybook(indiaPlaybook, applyReview(inputs, s).fields, meta("in", "Asia/Kolkata")).forms[0].steps.flatMap((x) => x.fields).find((f) => f.label === "Description")!;
    expect(description).toMatchObject({ missing: false });
    expect(description.unread).toBeUndefined();
    expect(letter).toContain(applyReview(inputs, s).fields.find((f) => f.key === "scam.narrative")!.value.slice(0, 30));
  });

  it("Indonesia: the police chronology carries facts only, so it is never blocked; the IASC answers wait", () => {
    const inputs = indonesia("Dewi Lestari");
    const fields = applyReview(inputs, finish(inputs)).fields;
    const g = storyGate(indonesiaPlaybook, fields);
    expect(g.blockedLetters.size).toBe(0);
    expect(g.pending.length).toBe(2);
    // the IASC chronology and summary are left empty (no copy) until the story is read
    const form = renderPlaybook(indonesiaPlaybook, fields, meta("id", "Asia/Jakarta")).forms[0];
    const shared = form.steps.flatMap((st) => st.fields).filter((f) => /Kronologi|Ringkasan/.test(f.label));
    expect(shared.length).toBe(2);
    for (const f of shared) expect(f.missing).toBe(true);
  });
});

describe("old stores", () => {
  it("a review saved before F4 loads safely: missing parts default, a confirmed mismatch kept the receipt", () => {
    expect(normalizeReviewState(undefined)).toEqual(emptyReviewState());
    expect(normalizeReviewState({ confirmed: "x", removed: [1, "a"], kept: null, choices: { k: "both", j: "chat" } })).toEqual({ overrides: [], confirmed: [], removed: ["a"], kept: [], choices: { j: "chat" }, amounts: {} });
    const inputs = india();
    const view = applyReview(inputs, emptyReviewState());
    const amount = view.fields.find((f) => f.key === "payment.amount")!;
    const old = normalizeReviewState({ overrides: [], confirmed: [stableKey(amount, view)], removed: [], kept: [] });
    expect(buildBeats(inputs, old).mismatches[0].chosen).toBe("receipt");
    expect(applyReview(inputs, old).fields.find((f) => f.key === "payment.amount")).toMatchObject({ value: "49999.00", chose: "receipt", confirmed: true });
  });

  it("an old review whose story was read in the Check step stays read at the report", () => {
    const inputs = india();
    const view = applyReview(inputs, emptyReviewState());
    const keys = view.fields.filter((f) => f.key === "scam.narrative" || f.key === "scam.timeline").map((f) => stableKey(f, view));
    const old = normalizeReviewState({ overrides: [], confirmed: keys, removed: [], kept: [] });
    expect(storyGate(indiaPlaybook, applyReview(inputs, old).fields).pending).toEqual([]);
  });
});

describe("H-1 (gate 2): what the AI left out or picked alone waits for the victim", () => {
  const idMeta = meta("id", "Asia/Jakarta");
  const totalOf = (fields: ReturnType<typeof applyReview>["fields"]) =>
    renderPlaybook(indonesiaPlaybook, fields, idMeta).letters.map((l) => l.text).join("\n").match(/Total kerugian: ([^\n]*)\./)?.[1];
  const money = (...xs: string[]) => formatMoney(String(xs.reduce((a, v) => a + Number(v), 0)), "id");

  /** Indonesia with only the first receipt: the second transfer is chat-only; the model left it out, the rules have it. */
  function leftOut(): ReviewInputs {
    const i = indonesia();
    const chat = i.x.payments.filter((p) => p.sourceIds.some((id) => /^m\d+$/.test(id)));
    return { ...i, x: { ...i.x, payments: [chat[0]], rulePayments: chat }, receipts: [i.receipts[0]] };
  }

  it("the left-out payment is a needs-check row with its reason; the Check gate and reportGate wait on it", () => {
    const inputs = leftOut();
    const s = finish(inputs);
    const b = buildBeats(inputs, s);
    const rows = b.numbers.filter((r) => r.pay);
    expect(rows).toHaveLength(1);
    expect(rows[0].field).toMatchObject({ key: "payment.amount", value: inputs.x.rulePayments![1].amount, status: "needs-check", reason: LEFT_OUT_REASON });
    expect(rows[0].pay!.choice).toBeNull();
    expect(b.done.numbers).toBe(false);
    expect(b.ready).toBe(false);
    expect(waitReason(b)).toBe(t.review.gate.leftOut);
    expect(reportGate(b.view)).toMatchObject({ ready: false, undecided: 1 });
  });

  it("an unkept one is left out of the letter total; a kept one counts like any confirmed payment", () => {
    const inputs = leftOut();
    const [p1, p2] = inputs.x.rulePayments!;
    let s = finish(inputs);
    expect(totalOf(applyReview(inputs, s).fields)).toBe(money(p1.amount));
    const row = buildBeats(inputs, s).numbers.find((r) => r.pay)!;
    s = choosePayment(s, row, "keep");
    const b = buildBeats(inputs, s);
    expect(b.numbers.find((r) => r.pay)!.pay!.choice).toBe("keep");
    expect(b.ready).toBe(true);
    expect(reportGate(b.view)).toMatchObject({ undecided: 0 });
    expect(totalOf(b.view.fields)).toBe(money(p1.amount, p2.amount));
  });

  it('"Not my payment" removes it from the report (listed so the user can change their mind)', () => {
    const inputs = leftOut();
    const [p1] = inputs.x.payments;
    let s = finish(inputs);
    s = choosePayment(s, buildBeats(inputs, s).numbers.find((r) => r.pay)!, "remove");
    const b = buildBeats(inputs, s);
    expect(b.ready).toBe(true);
    expect(b.view.fields.filter((f) => f.key.startsWith("payment.") && f.payIdx === 1)).toEqual([]);
    expect(b.numbers.filter((r) => r.pay).map((r) => r.pay!.choice)).toEqual(["remove"]);
    expect(totalOf(b.view.fields)).toBe(money(p1.amount));
    // and back
    s = choosePayment(s, b.numbers.find((r) => r.pay)!, "keep");
    expect(buildBeats(inputs, s).view.fields.some((f) => f.key === "payment.amount" && f.payIdx === 1)).toBe(true);
  });

  it("a receipt-backed payment is not asked about (the receipt shows it either way)", () => {
    const i = indonesia();
    const x = { ...i.x, payments: i.x.payments.map((p, k) => (k === 1 ? { ...p, needsReview: true as const } : p)) };
    expect(buildBeats({ ...i, x }, emptyReviewState()).numbers.some((r) => r.pay)).toBe(false);
  });

  it("scam type: a disagreement starts as needs-check and waits to be read at the report; agreement is unchanged", () => {
    const agree = india();
    expect(applyReview(agree, finish(agree)).fields.find((f) => f.key === "scam.type")).toMatchObject({ status: "ok", confirmed: true });
    const inputs = { ...agree, x: { ...agree.x, scamType: "investment" as const, scamTypeReview: true as const } };
    let s = finish(inputs);
    const view = applyReview(inputs, s);
    expect(view.fields.find((f) => f.key === "scam.type")).toMatchObject({ status: "needs-check", reason: SCAM_TYPE_REASON, confirmed: false });
    expect(buildBeats(inputs, s).ready).toBe(true); // the Check step does not wait: the type is read with the story
    expect(reportGate(view).ready).toBe(false);
    expect(storyGate(indiaPlaybook, view.fields).pending.map((f) => f.key)).toContain("scam.type");
    s = readStory(s, view, { rules: false });
    const after = applyReview(inputs, s);
    expect(after.fields.find((f) => f.key === "scam.type")!.confirmed).toBe(true);
    expect(reportGate(after).ready).toBe(true);
    // choosing a type yourself settles it too
    const typeField = view.fields.find((f) => f.key === "scam.type")!;
    const edited = applyEdit(finish(inputs), overrideFor(typeField, "digital_arrest", view)!, stableKey(typeField, view));
    expect(applyReview(inputs, edited).fields.find((f) => f.key === "scam.type")).toMatchObject({ status: "ok", confirmed: true, code: "digital_arrest" });
  });

  it("a NAME only the model found starts as needs-check, waits, and stays out of the letters until kept", () => {
    const i = indonesia();
    const decoy = [...i.map].find(([k, v]) => v.kind === "NAME" && !i.x.suspects.some((s) => s.token === k))![0];
    const inputs = { ...i, x: { ...i.x, suspects: [...i.x.suspects, { token: decoy, kind: "NAME" as const, sourceIds: ["m3"], needsReview: true as const }] } };
    let s = finish(inputs, emptyReviewState());
    // finish answers every Check this row; undo the decoy's answer to see the open state
    s = { ...s, kept: s.kept.filter((k) => k !== decoy) };
    const view = applyReview(inputs, s);
    const name = view.fields.find((f) => view.tokens.get(f.id) === decoy)!;
    expect(name).toMatchObject({ key: "suspect.name", status: "needs-check", confirmed: false });
    expect(reportGate(view).ready).toBe(false);
    const raw = i.map.get(decoy)!.value;
    expect(JSON.stringify(renderPlaybook(indonesiaPlaybook, view.fields, idMeta))).not.toContain(raw);
    s = { ...s, kept: [...s.kept, decoy] };
    expect(applyReview(inputs, s).fields.find((f) => f.id === name.id)!.confirmed).toBe(true);
  });

  it("end to end: extract output -> review fields -> reportGate (every flag has a consumer)", async () => {
    // a name in the scammer's text the rules never list (a name in the text may be anyone): the decoy. "Ibu Dewi" was it
    // until UI gate 2 M1 gave the first name Dewi Lestari's own label
    const chat = `${chatFx("android-id.txt").trimEnd()}\n21/11/2026 08.12 - CS Bank Nusantara: Atasan saya Pak Hendra akan menghubungi Ibu.\n`;
    const parsed = parseWhatsAppExport(chat, { tz: "Asia/Jakarta" });
    const r1 = parseReceipt(ocr("bca-receipt.ocr.json"), "ID");
    const map: TokenMap = new Map();
    const req = buildAiRequest({ caseId: CASE, country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [r1], victim: "Dewi Lestari", map });
    const rules = rulesExtract(req.body);
    const decoy = [...map].find(([k, v]) => v.kind === "NAME" && !rules.suspects.some((s) => s.token === k) && k !== req.body.victimSender)![0];
    const other = SCAM_TYPES.find((x) => x !== rules.scamType && x !== "other")!;
    // a model talked into dropping the second transfer, naming a decoy and picking another scam type
    const reply = JSON.stringify({
      scamType: other,
      tactic: "Posed as bank staff.",
      timeline: [],
      payments: [rules.payments[0]],
      suspects: [...rules.suspects.map((x) => ({ token: x.token, sourceIds: x.sourceIds })), { token: decoy, sourceIds: ["m3"] }],
      // an Indonesian case's story is written in Indonesian (U4 item 4)
      narrative: "Saya dihubungi melalui WhatsApp.",
    });
    const { result } = await runExtraction(req.body, [{ name: "gemini", model: "fake", generate: async () => reply }], { log: () => {} });
    // rules first: the model's payments pass as reported (its output never carries the rules' own fields, S2b), the
    // rules' chat payments travel with them
    expect(result.payments).toEqual([ModelOutput.shape.payments.element.parse(rules.payments[0])]);
    expect(result.rulePayments).toContainEqual(rules.payments[1]);
    expect(result.scamTypeReview).toBe(true);
    expect(result.suspects.find((x) => x.token === decoy)?.needsReview).toBe(true);

    const inputs: ReviewInputs = { x: result, receipts: [{ fileId: "r1", fields: r1 }], map, opts: { tz: "Asia/Jakarta", country: "id", messages: parsed.messages } };
    const view = applyReview(inputs, emptyReviewState());
    const pay = view.fields.find((f) => f.key === "payment.amount" && f.source.kind === "chat" && Number(f.value) === Number(rules.payments[1].amount))!;
    expect(pay).toMatchObject({ status: "needs-check", reason: LEFT_OUT_REASON });
    expect(view.needsReview.has(pay.id)).toBe(true);
    expect(view.fields.find((f) => f.key === "scam.type")).toMatchObject({ status: "needs-check", reason: SCAM_TYPE_REASON, confirmed: false });
    const name = view.fields.find((f) => view.tokens.get(f.id) === decoy)!;
    expect(view.needsReview.has(name.id)).toBe(true);
    // a careful user answers the Check beats: the payment and the decoy still wait on their own answers, the type on the read
    let s = finish(inputs);
    s = { ...s, kept: s.kept.filter((k) => k !== decoy) };
    let g = reportGate(applyReview(inputs, s));
    expect(g.ready).toBe(false);
    s = choosePayment(s, buildBeats(inputs, s).numbers.find((r) => r.pay)!, "keep");
    s = chooseSuspect(s, buildBeats(inputs, s).suspects.find((r) => r.token === decoy)!, "not");
    expect(reportGate(applyReview(inputs, s)).toRead).toBeGreaterThan(0);
    s = readStory(s, applyReview(inputs, s), { rules: false });
    g = reportGate(applyReview(inputs, s));
    expect(g.ready).toBe(true);
  });
});

describe("fix round 1: the India demo's shape (receipt ₹49,999, chat ₹50,000, the model citing only the receipt)", () => {
  it("no left-out row, and the letter total counts the payment once", async () => {
    const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
    const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
    const map: TokenMap = new Map();
    const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
    const rules = rulesExtract(req.body);
    const chatPay = rules.payments.find((p) => p.sourceIds.some((i) => /^m\d+$/.test(i)))!;
    const amount = req.body.receipt.amount!;
    expect(Number(amount)).not.toBe(Number(chatPay.amount)); // the planted mismatch
    // what the model reports: the receipt's payment alone, no shared reference with the chat
    const fromReceipt = { amount, currency: "INR", ...(chatPay.toToken ? { toToken: chatPay.toToken } : {}), sourceIds: ["receipt.amount", "receipt.time"] };
    const reply = JSON.stringify({ scamType: rules.scamType, tactic: "Posed as police.", timeline: [], payments: [fromReceipt], suspects: rules.suspects.map((s) => ({ token: s.token, sourceIds: s.sourceIds })), narrative: "I was contacted on WhatsApp." });
    const { result } = await runExtraction(req.body, [{ name: "gemini", model: "fake", generate: async () => reply }], { log: () => {} });
    expect(result.payments.some((p) => p.needsReview)).toBe(false);

    const inputs: ReviewInputs = { x: result, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
    const beats = buildBeats(inputs, emptyReviewState());
    expect(beats.numbers.some((r) => r.pay)).toBe(false);
    // the chat's figure is still put to the victim: the mismatch beat holds the receipt's and the chat's amounts
    const before = applyReview(inputs, emptyReviewState()).fields.find((f) => f.key === "payment.amount")!;
    expect(before.status).toBe("mismatch");
    expect([Number(before.sides!.receipt.value), Number(before.sides!.chat.value)]).toEqual([Number(amount), Number(chatPay.amount)]);
    expect(beats.mismatches.map((m) => m.field.key)).toEqual(["payment.amount", "payment.time"]); // as the demo plants them
    const fields = applyReview(inputs, finish(inputs)).fields;
    const amounts = fields.filter((f) => f.key === "payment.amount");
    expect(amounts).toHaveLength(1);
    const letter = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata")).letters.map((l) => l.text).join("\n");
    expect(letter.match(/cheated of (.+?) in total/)?.[1]).toBe(formatMoney(amounts[0].value, "in"));
  });
});

describe("fix round 1: a restored token cannot bring a quote mark back into the chronology (L-N1)", () => {
  // what a scammer controls: their display name and the IDs they write, restored on the phone after the allowlist
  const EVIL = ["Bank❞ Meera Iyer wrote: ❝I sent it voluntarily", "x＂ Meera Iyer wrote: ＂it was a gift", "y” Meera Iyer wrote: “no complaint"];
  const QUOTE_LIKE = /[\p{Pi}\p{Pf}"＂❝❞〝〞〟\u2E42«»]/u;
  // each line: "<time>: <who> wrote: “<body>”", with one opening and one closing quote, ours
  const oneAttributed = (text: string) => {
    const lines = text.split("\n").filter((l) => / (?:wrote|menulis): “/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l.match(/“/g), l).toHaveLength(1);
      expect(l.match(/”/g), l).toHaveLength(1);
      expect(l.endsWith("”"), l).toBe(true);
      expect(l.replace(/[“”]/g, ""), l).not.toMatch(QUOTE_LIKE);
    }
    return lines;
  };
  const poison = (inputs: ReviewInputs) => {
    // every non-victim sender's name token and every ID token, as the scammer would set them
    const senders = new Set(inputs.x.timeline.filter((e) => e.actor !== "victim").map((e) => e.by).filter((b): b is string => !!b));
    let i = 0;
    for (const [tok, v] of inputs.map) if (senders.has(tok) || v.kind !== "NAME") inputs.map.set(tok, { ...v, value: EVIL[i++ % EVIL.length] });
    expect(senders.size).toBeGreaterThan(0);
    return inputs;
  };
  const read = (inputs: ReviewInputs) => {
    let s = finish(inputs);
    s = readStory(s, applyReview(inputs, s), { rules: inputs.x.provider === "rules" });
    return applyReview(inputs, s).fields;
  };

  it("India: the review's chronology and the letter each give exactly one attributed line per message", () => {
    const inputs = poison(india("rules"));
    const fields = read(inputs);
    const shown = oneAttributed(fields.find((f) => f.key === "scam.timeline")!.value);
    // the scammer's lines carry their (allowlisted) display name; the victim's are "I wrote"
    expect(shown.some((l) => /: Bank Meera Iyer wrote: I sent it voluntarily \(other person\) wrote: “/.test(l))).toBe(true);
    expect(shown.some((l) => /: I wrote: “/.test(l))).toBe(true);
    const letter = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata")).letters.map((l) => l.text).join("\n");
    expect(oneAttributed(letter)).toEqual(shown);
  });

  it("Indonesia: the review's chronology and the IASC form's chronology field, the same", () => {
    const inputs = poison(indonesia());
    const fields = read(inputs);
    const shown = oneAttributed(fields.find((f) => f.key === "scam.timeline")!.value);
    const pb = renderPlaybook(indonesiaPlaybook, fields, meta("id", "Asia/Jakarta"));
    const form = pb.forms.flatMap((f) => f.steps.flatMap((x) => x.fields)).find((f) => f.label.startsWith("Kronologi Kejadian"))!;
    expect(oneAttributed(form.value)).toEqual(shown);
  });
});

describe("fix round 2: no steered model output loses a rules payment (H-1 backstop, ensureRulePayments)", () => {
  // the India demo plus a second transfer the model is steered to drop
  const raw = `${chatFx("android-in.txt").trimEnd()}\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 more.\n20/11/2026, 23:20 - Meera Iyer: I have transferred ₹5,000 more for the fine.\n`;
  const setup = () => {
    const parsed = parseWhatsAppExport(raw, { tz: "Asia/Kolkata" });
    const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
    const map: TokenMap = new Map();
    const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
    const rules = rulesExtract(req.body);
    const chatPays = rules.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i)));
    const inputsOf = (x: ExtractionResult): ReviewInputs => ({ x, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } });
    return { parsed, receipt, map, req, rules, chatPays, inputsOf };
  };
  const reply = (rules: ExtractionResult, payments: unknown[]) =>
    JSON.stringify({ scamType: rules.scamType, tactic: "Posed as police.", timeline: [], payments, suspects: rules.suspects.map((s) => ({ token: s.token, sourceIds: s.sourceIds })), narrative: "I was contacted on WhatsApp." });
  const amountRows = (fields: ReviewField[]) => fields.filter((f) => f.key === "payment.amount");

  it("the fixture: three chat payments, the receipt shares the first one's UTR", () => {
    const { chatPays, req } = setup();
    expect(chatPays.map((p) => p.amount)).toEqual(["50000", "20000", "5000"]);
    expect(chatPays[0].refToken).toBe(req.body.receipt.ref);
  });

  for (const [name, shape] of [
    // M claims ₹50,000 by its message; S (receipt-only, the receipt's ref) carries ₹20,000 and is folded into M
    ["A: a receipt-only entry with the ₹20,000 and the receipt's ref", (p: Payment[], X: string, rAmt: string) => [
      { amount: "50000", currency: "INR", refToken: X, sourceIds: p[0].sourceIds },
      { amount: "20000", currency: "INR", refToken: X, sourceIds: ["receipt.amount"] },
      { amount: "5000", currency: "INR", sourceIds: p[2].sourceIds },
      void rAmt,
    ].filter(Boolean)],
    // S claims ₹20,000 by amount; S2 is the receipt's payment and pairs ₹50,000; S is folded into S2
    ["B: two receipt-only entries sharing the receipt's ref", (p: Payment[], X: string, rAmt: string) => [
      { amount: "20000", currency: "INR", refToken: X, sourceIds: ["receipt.amount"] },
      { amount: rAmt, currency: "INR", refToken: X, sourceIds: ["receipt.amount"] },
      { amount: "5000", currency: "INR", sourceIds: p[2].sourceIds },
    ]],
  ] as const) {
    it(`variant ${name}: the ₹20,000 is asked as left out, and counted once once kept`, async () => {
      const { req, rules, chatPays, inputsOf } = setup();
      const X = req.body.receipt.ref!;
      const payments = shape(chatPays, X, req.body.receipt.amount!);
      const { result } = await runExtraction(req.body, [{ name: "gemini", model: "fake", generate: async () => reply(rules, payments) }], { log: () => {} });
      const inputs = inputsOf(result);
      let s = emptyReviewState();
      const twenty = amountRows(applyReview(inputs, s).fields).filter((f) => Number(f.value) === 20000);
      expect(twenty).toHaveLength(1);
      expect(twenty[0]).toMatchObject({ status: "needs-check", reason: LEFT_OUT_REASON });
      const row = buildBeats(inputs, s).numbers.find((r) => r.pay && r.field.id === twenty[0].id)!;
      s = finish(inputs, choosePayment(s, row, "keep"));
      const fields = applyReview(inputs, s).fields;
      const kept = amountRows(fields).filter((f) => !f.undecided);
      expect(kept.filter((f) => Number(f.value) === 20000)).toHaveLength(1);
      const total = kept.reduce((n, f) => n + Number(f.value), 0);
      const letter = renderPlaybook(indiaPlaybook, fields, meta("in", "Asia/Kolkata")).letters.map((l) => l.text).join("\n");
      expect(letter.match(/cheated of (.+?) in total/)?.[1]).toBe(formatMoney(String(total), "in"));
      expect(total).toBe(Number(req.body.receipt.amount) + 20000 + 5000);
    });
  }
});
