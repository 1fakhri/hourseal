// F4: each suspect shows exactly one question, with 48 px toggles; the case-number hint never decides for the user.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { buildBeats, chooseMismatch, chooseSuspect, clearMismatch, typeMismatch } from "@/lib/review/beats";
import { choiceLines } from "@/app/case/[id]/report/ReportScreen";
import type { LocalCase } from "@/lib/store/db";
import { applyReview, emptyReviewState, overrideFor } from "@/lib/review/model";
import type { BeatCtx } from "./Beats";
import { MismatchBody, Resolved } from "./MismatchBeat";
import { SuspectsBody } from "./SuspectsBeat";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;

function setup() {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  // a model's result as runExtraction returns it: rulePayments always set (rules-first rows)
  const rules = rulesExtract(req.body);
  const rulePayments = rules.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i)));
  const inputs = { x: { ...rules, provider: "gemini" as const, rulePayments }, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in" as const, messages: parsed.messages } };
  const beats = buildBeats(inputs, emptyReviewState());
  const ctx: BeatCtx = { country: "in", tz: "Asia/Kolkata", byId: new Map(parsed.messages.map((m) => [m.id, m])), victim: "Meera Iyer", receipts: [], urls: new Map(), see: () => {}, edit: () => null };
  return { beats, ctx, inputs };
}

describe("Who did you pay?", () => {
  it("each suspect shows at most one question; the case number is typed as one (UI gate 2, M2)", () => {
    const { beats, ctx } = setup();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
    expect(screen.queryByText(/remove it/i)).toBeNull();
    for (const li of screen.getAllByRole("listitem")) {
      const questions = within(li).queryAllByText(/\?$/);
      expect(questions.length).toBeLessThanOrEqual(1);
    }
    // the whole case number, prefix and all, never "Scammer's bank account"
    const fir = screen.getByText("MCC/2026/11842").closest("li")!;
    expect(fir).toHaveTextContent("Looks like a case number (from “FIR No. MCC/2026/11842”)");
    expect(fir).not.toHaveTextContent("Scammer's bank account");
    // before the screen preselects it: one question, pre-marked "Check this"
    expect(within(fir).getAllByText(/\?$/).map((x) => x.textContent)).toEqual(["Check this: This may be a case number, not a bank account. Is it the scammer's?"]);
    expect(within(fir).getAllByText("Check this")).toHaveLength(1);
  });

  it("the case number is asked, never pre-answered (commit review): the gate waits on it, the user decides", () => {
    const { inputs, ctx } = setup();
    const beats = buildBeats(inputs, emptyReviewState());
    const row = beats.suspects.find((x) => x.caseNumber)!;
    expect(row).toMatchObject({ choice: null, check: true, caseLike: true, suggest: "not", caseNumber: { quote: "FIR No. MCC/2026/11842" } });
    expect(beats.ready).toBe(false);
    const onChoose = vi.fn();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={onChoose} onConfirmRest={() => {}} />);
    const fir = screen.getByText("MCC/2026/11842").closest("li")!;
    const group = within(fir).getByRole("group", { name: "Is MCC/2026/11842 the scammer's?" });
    const [yes, no] = within(group).getAllByRole("button");
    for (const b of [yes, no]) expect(b).toHaveAttribute("aria-pressed", "false");
    expect(no).toHaveAccessibleName("Not the scammer's (likely)");
    for (const b of [yes, no]) expect(b.className).toContain("min-h-12");
    fireEvent.click(yes);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ caseLike: true }), "scammer");
    // answering it (either way) is what lets the report through
    const answered = chooseSuspect(emptyReviewState(), row, "not");
    expect(buildBeats(inputs, answered).suspects.find((x) => x.caseNumber)!.choice).toBe("not");
    expect(applyReview(inputs, answered).fields.some((f) => f.value === "MCC/2026/11842")).toBe(false);
  });

  it("an unanswered hint is part of the button's label, never a pill over its border (m3)", () => {
    const { beats, ctx } = setup();
    const fir = beats.suspects.find((x) => x.caseNumber)!;
    render(<SuspectsBody rows={[{ ...fir, caseNumber: undefined }]} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
    const group = screen.getByRole("group", { name: /the scammer's\?$/ });
    const [yes, no] = within(group).getAllByRole("button");
    expect(yes).toHaveAccessibleName("Scammer's");
    expect(no).toHaveAccessibleName("Not the scammer's (likely)");
    for (const b of [yes, no]) expect(b).toHaveAttribute("aria-pressed", "false");
    // an account written after a case word is typed for what it may be
    expect(screen.getAllByText(/Account or case number/).length).toBeGreaterThan(0);
  });

  it("only Check this rows get toggles; the rest is a short list behind one answer, and Change one opens each row", () => {
    const { beats, ctx } = setup();
    const onChoose = vi.fn();
    const onConfirmRest = vi.fn();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={onChoose} onConfirmRest={onConfirmRest} />);
    const asked = beats.suspects.filter((x) => x.check).length;
    const rest = beats.suspects.filter((x) => !x.check);
    expect(rest.length).toBeGreaterThan(0);
    expect(screen.getAllByRole("group", { name: /the scammer's\?$/ })).toHaveLength(asked);
    const first = rest[0].field.value;
    const upi = screen.getByText(first).closest("li")!;
    expect(within(upi).queryAllByRole("button")).toHaveLength(0); // read-only until Change one
    fireEvent.click(screen.getByRole("button", { name: "Yes, these are the scammer's" }));
    expect(onConfirmRest).toHaveBeenCalledOnce();
    // the user can still say any of them is not the scammer's
    fireEvent.click(screen.getByRole("button", { name: "Change one" }));
    expect(screen.getAllByRole("group", { name: /the scammer's\?$/ })).toHaveLength(asked + rest.length);
    const row = screen.getByText(first).closest("li")!;
    // "Change one" is one toggle per row (pressed: not the scammer's), not the full two-way choice again
    const toggle = within(row).getByRole("button", { name: "Not the scammer's" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(within(row).queryByRole("button", { name: "Scammer's" })).toBeNull();
    fireEvent.click(toggle);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ key: rest[0].key }), "not");
  });
});

describe("Neither is right (F4 M8)", () => {
  it("a typed amount is 'You entered', never 'Your receipt says', and is offered as the user's own", () => {
    const { ctx, inputs } = setup();
    const m = buildBeats(inputs, emptyReviewState()).mismatches.find((x) => x.kind === "amount")!;
    const view = applyReview(inputs, emptyReviewState());
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    // typed, then reopened (cleared) so the choice shows again with the typed value on its side
    const s = clearMismatch(typeMismatch(emptyReviewState(), overrideFor(f, "45000", view)!, m), m);
    const items = buildBeats(inputs, s).mismatches;
    render(<MismatchBody items={items} ctx={ctx} onChoose={() => {}} onClear={() => {}} onType={() => null} />);
    expect(screen.getByText(/^You entered/).textContent).toBe("You entered ₹45,000. The chat says ₹50,000.");
    expect(screen.queryByText(/^Your receipt says/)).toBeNull();
    expect(screen.getByText("What you entered")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use ₹45,000 (yours)" })).toBeTruthy();
  });

  it("type, reopen, choose the chat: the set-aside value is still 'You had entered', not the receipt's (P2 review I2)", () => {
    const { ctx, inputs } = setup();
    const m = buildBeats(inputs, emptyReviewState()).mismatches.find((x) => x.kind === "amount")!;
    const view = applyReview(inputs, emptyReviewState());
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    const typed = typeMismatch(emptyReviewState(), overrideFor(f, "45000", view)!, m);
    const s = chooseMismatch(clearMismatch(typed, m), m, "chat");
    const after = buildBeats(inputs, s).mismatches.find((x) => x.kind === "amount")!;
    expect(after).toMatchObject({ typed: "receipt", chosen: "chat" });
    const { container } = render(<Resolved m={after} ctx={ctx} />);
    expect(container.textContent).toBe("Using ₹50,000 from the chat. You had entered ₹45,000; we'll mention it in your report.");
    expect(container.textContent).not.toMatch(/receipt/);
    // the report's notice reads the same fields
    const fields = applyReview(inputs, s).fields;
    const lines = choiceLines(fields, { country: "in", tz: "Asia/Kolkata" } as LocalCase, applyReview(inputs, s).edited);
    expect(lines).toContain("You used ₹50,000 from the chat. You had entered ₹45,000.");
    expect(lines.join(" ")).not.toMatch(/receipt said/);
  });
});
