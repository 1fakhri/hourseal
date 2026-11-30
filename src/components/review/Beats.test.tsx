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
import { buildBeats } from "@/lib/review/beats";
import { emptyReviewState } from "@/lib/review/model";
import { SuspectsBody, type BeatCtx } from "./Beats";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;

function setup() {
  const parsed = parseWhatsAppExport(chatFx("android-in.txt"), { tz: "Asia/Kolkata" });
  const receipt = parseReceipt(ocr("upi-receipt.ocr.json"), "IN");
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim: "Meera Iyer", map });
  const inputs = { x: { ...rulesExtract(req.body), provider: "gemini" as const }, receipts: [{ fileId: "r1", fields: receipt }], map, opts: { tz: "Asia/Kolkata", country: "in" as const, messages: parsed.messages } };
  const beats = buildBeats(inputs, emptyReviewState());
  const ctx: BeatCtx = { country: "in", tz: "Asia/Kolkata", byId: new Map(parsed.messages.map((m) => [m.id, m])), victim: "Meera Iyer", receipts: [], urls: new Map(), see: () => {}, edit: () => null };
  return { beats, ctx };
}

describe("Who did you pay?", () => {
  it("each suspect shows at most one question; the old 'AI wasn't sure... remove it' box is gone", () => {
    const { beats, ctx } = setup();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
    expect(screen.queryByText(/remove it/i)).toBeNull();
    for (const li of screen.getAllByRole("listitem")) {
      const questions = within(li).queryAllByText(/\?$/);
      expect(questions.length).toBeLessThanOrEqual(1);
    }
    const fir = screen.getByText("2026/11842").closest("li")!;
    // one question, pre-marked "Check this"
    expect(within(fir).getAllByText(/\?$/).map((x) => x.textContent)).toEqual(["Check thisThis may be a case number, not a bank account. Is it the scammer's?"]);
    expect(within(fir).getAllByText("Check this")).toHaveLength(1);
  });

  it("the choice is two toggles, nothing pressed until the user answers; the hint only points", () => {
    const { beats, ctx } = setup();
    const onChoose = vi.fn();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={onChoose} onConfirmRest={() => {}} />);
    const fir = screen.getByText("2026/11842").closest("li")!;
    const group = within(fir).getByRole("group", { name: "Is 2026/11842 the scammer's?" });
    const [yes, no] = within(group).getAllByRole("button");
    expect(yes).toHaveAccessibleName("Scammer's");
    expect(no).toHaveAccessibleName("Not the scammer's");
    for (const b of [yes, no]) {
      expect(b).toHaveAttribute("aria-pressed", "false");
      expect(b.className).toContain("min-h-12");
    }
    fireEvent.click(no);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ caseLike: true }), "not");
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
    fireEvent.click(within(row).getByRole("button", { name: "Not the scammer's" }));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ key: rest[0].key }), "not");
  });
});
