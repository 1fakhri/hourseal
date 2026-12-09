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
import { CASE_LIKE_REASON } from "./buildFields";
import { applyReview, emptyReviewState, normalizeReviewState, overrideFor, reportGate, stableKey, type ReviewInputs, type ReviewState } from "./model";
import {
  applyEdit,
  buildBeats,
  chooseMismatch,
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

/** The device pipeline end to end; `provider` stands in for a model run (the rules output with the model's label). */
function india(provider: "rules" | "gemini" = "gemini"): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  const x = { ...rulesExtract(req.body), provider };
  return { x, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in", messages: parsed.messages } };
}
function indonesia(victim?: string): ReviewInputs {
  const parsed = parseWhatsAppExport(chatFx("android-id.txt"), { tz: "Asia/Jakarta" });
  const r1 = parseReceipt(ocr("bca-receipt.ocr.json"), "ID");
  const r2 = parseReceipt(ocr("bca-receipt-2.ocr.json"), "ID");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: CASE, country: "id", messages: parsed.messages, senders: parsed.senders, receipts: [r1, r2], victim, map });
  return {
    x: { ...rulesExtract(req.body), provider: "gemini" },
    receipts: [
      { fileId: "r1", fields: r1 },
      { fileId: "r2", fields: r2 },
    ],
    map,
    opts: { tz: "Asia/Jakarta", country: "id", messages: parsed.messages },
  };
}

/** Every beat answered the way a careful user would: the receipt's amount, the numbers confirmed, the case number not theirs. */
function finish(inputs: ReviewInputs, s: ReviewState = emptyReviewState()): ReviewState {
  let b = buildBeats(inputs, s);
  for (const m of b.mismatches.filter((x) => !x.chosen)) s = chooseMismatch(s, m, "receipt");
  b = buildBeats(inputs, s);
  s = confirmNumbers(s, b);
  b = buildBeats(inputs, s);
  for (const r of b.suspects.filter((x) => x.check)) s = chooseSuspect(s, r, r.caseLike ? "not" : "scammer");
  return confirmSuggested(s, buildBeats(inputs, s));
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
    expect(id.numbers.filter((x) => x.flagged).map((x) => x.field.key)).toEqual(["suspect.account"]);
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
    const inputs = indonesia(); // no victim given: the victim's own phone is listed as unsure
    let s = emptyReviewState();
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
    expect(normalizeReviewState({ confirmed: "x", removed: [1, "a"], kept: null, choices: { k: "both", j: "chat" } })).toEqual({ overrides: [], confirmed: [], removed: ["a"], kept: [], choices: { j: "chat" } });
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
