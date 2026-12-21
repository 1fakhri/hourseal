// F4: each suspect shows exactly one question, with 48 px toggles; the case-number hint never decides for the user.
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { rulesExtract } from "@/lib/ai/rules";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { buildBeats, chooseMismatch, chooseSuspect, clearMismatch, confirmNumbers, confirmSuggested, typeMismatch, type SuspectRow } from "@/lib/review/beats";
import { india, indonesia } from "@/lib/review/testkit";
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
    // one question in plain words, no "Check this" label before it (taste-8 ruling 9)
    expect(within(fir).getAllByText(/\?$/).map((x) => x.textContent)).toEqual(["This may be a case number, not a bank account. Is it the scammer's?"]);
    expect(within(fir).getByText("This may be a case number, not a bank account. Is it the scammer's?").closest("p")!.textContent).toMatch(
      /^This may be a case number, not a bank account\. Is it the scammer's\?/,
    );
    expect(within(fir).queryByText("Check this")).toBeNull();
  });

  it("the case number is asked, never pre-answered (commit review): the gate waits on it, the user decides", () => {
    const { inputs, ctx } = setup();
    const beats = buildBeats(inputs, emptyReviewState());
    const row = beats.suspects.find((x) => x.caseNumber)!;
    expect(row).toMatchObject({ choice: null, check: true, caseLike: true, caseNumber: { quote: "FIR No. MCC/2026/11842" } });
    expect(beats.ready).toBe(false);
    const onChoose = vi.fn();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={onChoose} onConfirmRest={() => {}} />);
    const fir = screen.getByText("MCC/2026/11842").closest("li")!;
    const group = within(fir).getByRole("group", { name: "Is MCC/2026/11842 the scammer's?" });
    const [yes, no] = within(group).getAllByRole("button");
    for (const b of [yes, no]) expect(b).toHaveAttribute("aria-pressed", "false");
    // nothing leans either way (taste-9 ruling 9): no "probably" hint; each part names its identifier (R5 review M10)
    expect(no).toHaveAccessibleName("Not the scammer's, MCC/2026/11842");
    expect(within(fir).queryByText(/Probably/)).toBeNull();
    // 48 px targets: two compact choices side by side (check-who.html .who-ch: 48 px each, two columns on a phone)
    for (const b of [yes, no]) expect(b.parentElement!.className).toContain("who-ch");
    for (const b of [yes, no]) expect(b.className).toBe("choice compact");
    // the hint is words only: both buttons are drawn alike until one is tapped (U4 item 8)
    expect(no.className).toBe(yes.className);
    expect(no.className).not.toMatch(/shadow|border/);
    // the question in full words under the line at every width (taste-10 ruling 3), and it describes the answer
    const q = within(fir).getByText("This may be a case number, not a bank account. Is it the scammer's?");
    expect(q).toHaveAttribute("data-question");
    expect(q.className).toBe("who-q");
    expect(group).toHaveAttribute("aria-describedby", q.id);
    fireEvent.click(yes);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ caseLike: true }), "scammer");
    // answering it (either way) is what lets the report through
    const answered = chooseSuspect(emptyReviewState(), row, "not");
    expect(buildBeats(inputs, answered).suspects.find((x) => x.caseNumber)!.choice).toBe("not");
    expect(applyReview(inputs, answered).fields.some((f) => f.value === "MCC/2026/11842")).toBe(false);
  });

  it("names only the AI found are one card: a toggle each, one answer for the rest, none decided silently (S2 carry-over)", () => {
    const { beats, ctx } = setup();
    const base = beats.suspects.find((x) => !x.check)!;
    const name = (v: string, i: number): SuspectRow => ({
      ...base,
      key: `name-${i}`,
      removalKey: `rk-${i}`,
      token: `[NAME-${90 + i}]`,
      field: { ...base.field, id: `n${i}`, key: "suspect.name", value: v, sides: undefined },
      check: true,
      caseLike: false,
      choice: null,
      question: "The AI was not sure about this one. Check it against the chat.",
    });
    const rows = [name("Inspector Rathore", 1), name("Sunil Kumar", 2)];
    const onChoose = vi.fn();
    const onChooseMany = vi.fn();
    const { rerender } = render(<SuspectsBody rows={rows} ctx={ctx} onChoose={onChoose} onConfirmRest={() => {}} onChooseMany={onChooseMany} />);
    const card = screen.getByRole("region", { name: "Names only the AI found" });
    // each name keeps its own two toggles, nothing pressed
    const groups = within(card).getAllByRole("group");
    expect(groups).toHaveLength(2);
    for (const g of groups) for (const b of within(g).getAllByRole("button")) expect(b).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(groups[0]).getAllByRole("button")[0]);
    expect(onChoose).toHaveBeenCalledWith(rows[0], "scammer");
    // one answer for every name still open
    fireEvent.click(within(card).getByRole("button", { name: "None of these is the scammer's" }));
    expect(onChooseMany).toHaveBeenCalledWith(rows, "not");
    // once one is answered, the group answer covers only the others
    const answered = [{ ...rows[0], choice: "scammer" as const }, rows[1]];
    rerender(<SuspectsBody rows={answered} ctx={ctx} onChoose={onChoose} onConfirmRest={() => {}} onChooseMany={onChooseMany} />);
    fireEvent.click(screen.getByRole("button", { name: "The others aren't the scammer's" }));
    expect(onChooseMany).toHaveBeenLastCalledWith([rows[1]], "not");
  });

  it("an unanswered hint is words beside the question, never in the button's label or a pill over its border (m3)", () => {
    const { beats, ctx } = setup();
    const fir = beats.suspects.find((x) => x.caseNumber)!;
    render(<SuspectsBody rows={[{ ...fir, caseNumber: undefined }]} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
    const group = screen.getByRole("group", { name: /the scammer's\?$/ });
    const [yes, no] = within(group).getAllByRole("button");
    expect(yes).toHaveAccessibleName(/^Scammer's, /);
    expect(no).toHaveAccessibleName(/^Not the scammer's, /);
    expect(screen.queryByText(/Probably/)).toBeNull();
    for (const b of [yes, no]) expect(b).toHaveAttribute("aria-pressed", "false");
    // an account written after a case word is typed for what it may be
    expect(screen.getAllByText(/Account or case number/).length).toBeGreaterThan(0);
  });

  it("V3 T5: every detail from the chat has its own two choices; the suggested ones can be answered together", () => {
    const { beats, ctx } = setup();
    const onChoose = vi.fn();
    const onConfirmRest = vi.fn();
    render(<SuspectsBody rows={beats.suspects} ctx={ctx} onChoose={onChoose} onConfirmRest={onConfirmRest} />);
    const rest = beats.suspects.filter((x) => !x.check);
    expect(rest.length).toBeGreaterThan(1);
    // one group per detail (check-who.html: Scammer's | Not the scammer's on every row), nothing pressed
    const groups = screen.getAllByRole("group", { name: /the scammer's\?$/ });
    expect(groups).toHaveLength(beats.suspects.length);
    for (const g of groups) for (const b of within(g).getAllByRole("button")) expect(b).toHaveAttribute("aria-pressed", "false");
    // the count of answered details
    expect(screen.getByText(`0 of ${beats.suspects.length} answered`)).toBeTruthy();
    // the suggested ones together: one line button (never the page's primary, which is the action bar's)
    const together = screen.getAllByRole("button", { name: "Yes, these are the scammer's" });
    expect(together).toHaveLength(1);
    expect(together[0].getAttribute("data-variant")).toBe("line");
    fireEvent.click(together[0]);
    expect(onConfirmRest).toHaveBeenCalledOnce();
    // and each one on its own
    const row = screen.getByText(rest[0].field.value).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: `Not the scammer's, ${rest[0].field.value}` }));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ key: rest[0].key }), "not");
    expect(screen.queryByRole("button", { name: "Change one" })).toBeNull();
  });
});

// Mock judging round 3: after "Yes, these are the scammer's" the rows it left were far down the page and unnamed.
// The rows still open are said by count and by name under the list, and the first one is scrolled to, its choice focused.
describe("Who did you pay? after the bulk answer (mock judging round 3)", () => {
  it("says how many are left and which, and brings the first one into view", () => {
    const { beats, ctx, inputs } = setup();
    const scrolled: Element[] = [];
    const had = "scrollIntoView" in Element.prototype;
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      let rows = beats.suspects;
      const { rerender } = render(
        <SuspectsBody rows={rows} ctx={ctx} onChoose={() => {}} onConfirmRest={() => (rows = buildBeats(inputs, confirmSuggested(emptyReviewState(), beats)).suspects)} />,
      );
      expect(screen.queryByText(/left to answer/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Yes, these are the scammer's" }));
      rerender(<SuspectsBody rows={rows} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
      const open = rows.filter((x) => x.choice === null);
      expect(open.length).toBeGreaterThan(0);
      const status = screen.getByRole("status");
      expect(status.textContent).toContain(`${open.length} left to answer`);
      for (const x of open) expect(status.textContent).toContain(x.field.value);
      // the first open row is the one brought into view, and focus is on its first choice
      const first = document.querySelector('[data-suspect][data-choice="none"]')!;
      expect(scrolled).toContain(first);
      expect(first.contains(document.activeElement)).toBe(true);
      // all answered: the line goes
      const done = rows.map((x) => ({ ...x, choice: x.choice ?? ("not" as const) }));
      rerender(<SuspectsBody rows={done} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
      expect(screen.queryByText(/left to answer/)).toBeNull();
    } finally {
      if (had) Element.prototype.scrollIntoView = orig;
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});

// U10 item 2 (mock-judge round 2, fix item 3): on the Indonesia sample "Who did you pay?" listed only "CS Bank
// Nusantara"; the two scammer accounts from the receipts, already checked under "Check the numbers", were never
// mentioned there, so the step read as if it had skipped them. They are shown at the top of the step as already
// included: read-only, no buttons, not counted among the ones the user marks.
describe("Who did you pay? shows the receipts' payees as already in the report (U10 item 2)", () => {
  const ctxOf = (inputs: ReturnType<typeof indonesia>, victim: string): BeatCtx => ({
    country: inputs.opts.country,
    tz: inputs.opts.tz,
    byId: new Map(inputs.opts.messages!.map((m) => [m.id, m])),
    victim,
    receipts: [],
    urls: new Map(),
    see: () => {},
    edit: () => null,
  });
  const fromReceipts = (name = "From your receipts") => screen.getByRole("region", { name });

  it("Indonesia: both receipt accounts, each with its bank, shown as included; only the chat's name is asked about", () => {
    const inputs = indonesia("gemini");
    const beats = buildBeats(inputs, confirmNumbers(emptyReviewState(), buildBeats(inputs, emptyReviewState())));
    expect(beats.paid.map((p) => [p.field.value, p.bank])).toEqual([
      ["7712 0100 9834 105", "BRI"],
      ["0231847562", "BCA"],
    ]);
    const { rerender } = render(<SuspectsBody rows={beats.suspects} paid={beats.paid} ctx={ctxOf(inputs, "Dewi Lestari")} onChoose={() => {}} onConfirmRest={() => {}} />);
    const box = fromReceipts();
    const rows = within(box).getAllByRole("listitem");
    expect(rows.map((li) => li.textContent)).toEqual(["7712 0100 9834 105Scammer's bank account, BRIIn your report", "0231847562Scammer's bank account, BCAIn your report"]);
    expect(box).toHaveTextContent("You checked these on the last question. They're already in your report.");
    // read-only: nothing to press, and never one of the questions
    expect(within(box).queryAllByRole("button")).toHaveLength(0);
    expect(within(box).queryAllByRole("group")).toHaveLength(0);
    // the group sits above the step's own question list
    const list = screen.getByText("CS Bank Nusantara").closest("li")!;
    expect(box.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // "n of N answered" counts only what the user answers here: the one chat name, not the receipt accounts
    expect(screen.getByText("0 of 1 answered")).toBeTruthy();
    const s = confirmSuggested(confirmNumbers(emptyReviewState(), beats), beats);
    const after = buildBeats(inputs, s);
    rerender(<SuspectsBody rows={after.suspects} paid={after.paid} ctx={ctxOf(inputs, "Dewi Lestari")} onChoose={() => {}} onConfirmRest={() => {}} />);
    expect(screen.getByText("1 of 1 answered")).toBeTruthy();
    expect(within(fromReceipts()).getAllByRole("listitem")).toHaveLength(2);
  });

  it("India: the receipt's payee UPI ID is shown the same way, and the chat's UPI IDs are still asked about", () => {
    const inputs = india("gemini");
    const beats = buildBeats(inputs, emptyReviewState());
    expect(beats.paid.map((p) => [p.field.value, p.bank])).toEqual([["secure.helpdesk.mh@okaxis", undefined]]);
    render(<SuspectsBody rows={beats.suspects} paid={beats.paid} ctx={ctxOf(inputs, "Meera Iyer")} onChoose={() => {}} onConfirmRest={() => {}} />);
    const box = fromReceipts("From your receipt");
    expect(within(box).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["secure.helpdesk.mh@okaxisScammer's UPI IDIn your report"]);
    expect(box).toHaveTextContent("You checked this on the last question. It's already in your report.");
    expect(within(box).queryAllByRole("button")).toHaveLength(0);
    expect(within(box).queryByText("rbi.safecustody@oksbi")).toBeNull();
    expect(screen.getByText("rbi.safecustody@oksbi").closest("li")!).toHaveAttribute("data-suspect");
  });

  it("no receipt payee: no group", () => {
    const { beats, ctx } = setup();
    render(<SuspectsBody rows={beats.suspects} paid={[]} ctx={ctx} onChoose={() => {}} onConfirmRest={() => {}} />);
    expect(screen.queryByRole("region", { name: /From your receipt/ })).toBeNull();
  });
});

describe("the mismatch question (R2: radio sentences, a Continue that waits)", () => {
  it("Continue waits for an answer, then uses the chosen side; Neither asks for the value and types it", () => {
    const { ctx, inputs } = setup();
    const items = buildBeats(inputs, emptyReviewState()).mismatches.filter((m) => m.kind === "amount");
    const onChoose = vi.fn();
    const onType = vi.fn(() => null);
    const onDone = vi.fn();
    render(<MismatchBody items={items} ctx={ctx} onChoose={onChoose} onType={onType} onDone={onDone} />);
    const go = screen.getByRole("button", { name: "Continue" });
    expect(go).toBeDisabled();
    expect(go).toHaveAccessibleDescription("Choose one to continue");
    expect(screen.getByRole("group", { name: "Which did you pay?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "₹49,999, as on the receipt" }));
    expect(go).toBeEnabled();
    fireEvent.click(go);
    expect(onChoose).toHaveBeenCalledWith(items[0], "receipt");
    // the last difference answered: the next page
    expect(onDone).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("radio", { name: "Neither. I'll type the amount" }));
    const input = screen.getByRole("textbox", { name: "The amount you paid" });
    fireEvent.change(input, { target: { value: "45000" } });
    fireEvent.click(go);
    expect(onType).toHaveBeenCalledWith(items[0], "45000");
  });

  it("Cancel on Neither clears the field and returns focus to the Neither answer (R3 review, M10)", async () => {
    const { ctx, inputs } = setup();
    const items = buildBeats(inputs, emptyReviewState()).mismatches;
    render(<MismatchBody items={items} ctx={ctx} onChoose={() => {}} onType={() => null} />);
    const neither = screen.getByRole("radio", { name: "Neither. I'll type the amount" });
    fireEvent.click(neither);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "The amount you paid" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(neither));
  });
});

// V3 final fix M1: two differences on one page; the action bar's Back on the second goes to the first, not to Evidence
describe("two differences: Back from the second goes to the first", () => {
  it("the bar's Back is the page's own on the first difference, and the first difference on the second", () => {
    const { ctx, inputs } = setup();
    const items = buildBeats(inputs, emptyReviewState()).mismatches;
    expect(items.length).toBeGreaterThanOrEqual(2);
    const pageBack = vi.fn();
    // the action bar as ReviewScreen draws it: the difference's own Back when it gives one, else the page's
    const bar = (primary: React.ReactNode, back?: () => void) => (
      <div data-testid="bar">
        <button type="button" onClick={back ?? pageBack}>
          Back
        </button>
        {primary}
      </div>
    );
    render(<MismatchBody items={items} ctx={ctx} onChoose={() => {}} onType={() => null} bar={bar} />);
    const counter = () => document.querySelector(".q-label")!.textContent;
    expect(counter()).toMatch(/1 of 2$/);
    fireEvent.click(screen.getByRole("radio", { name: /, as on the receipt$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(counter()).toMatch(/2 of 2$/);
    fireEvent.click(within(screen.getByTestId("bar")).getByRole("button", { name: "Back" }));
    expect(pageBack).not.toHaveBeenCalled();
    expect(counter()).toMatch(/1 of 2$/);
    // on the first difference, Back is the page's own again (to Evidence)
    fireEvent.click(within(screen.getByTestId("bar")).getByRole("button", { name: "Back" }));
    expect(pageBack).toHaveBeenCalledOnce();
  });
});

describe("the evidence pair and the pen (V3 T5)", () => {
  it("the receipt and the chat side by side, each amount ringed (rA, rB) and the pen's line between them", () => {
    const { ctx, inputs } = setup();
    const items = buildBeats(inputs, emptyReviewState()).mismatches.filter((m) => m.kind === "amount");
    const { container } = render(<MismatchBody items={items} ctx={ctx} onChoose={() => {}} onType={() => null} />);
    const pair = container.querySelector(".pair")!;
    expect(pair).toBeTruthy();
    expect([...pair.querySelectorAll(".pair-cap")].map((x) => x.textContent)).toEqual(["Your receipt", "Your chat"]);
    const a = pair.querySelector("#rA")!;
    const b = pair.querySelector("#rB")!;
    // fix round 1 (money ruling): the depicted receipt prints the amount as the receipt does; HourSeal's own sentence
    // keeps formatMoney's
    expect(a.textContent).toBe("₹49,999.00");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your receipt says ₹49,999. In the chat, you said you sent ₹50,000.");
    expect(screen.getByRole("radio", { name: "₹49,999, as on the receipt" })).toBeTruthy();
    expect(b.textContent).toMatch(/50,000/);
    for (const x of [a, b]) expect(x.querySelector("svg.pen-ring")).toHaveAttribute("aria-hidden", "true");
    expect(pair.querySelector("#rB-b")!.contains(b)).toBe(true);
    expect(pair.querySelectorAll("svg.connector")).toHaveLength(1);
    // the pen's note, in red, and in words for a screen reader
    expect(pair.querySelector(".pen-note")!.textContent).toBe("One rupee apart.");
    // the video's App finding 1: the note states the gap; the question is asked once, by the heading
    expect(document.body.textContent!.split("Which did you pay?")).toHaveLength(2);
    // artefacts carry data-artefact (their colours are the depicted apps', never HourSeal's)
    expect(pair.querySelectorAll("[data-artefact]")).toHaveLength(2);
  });

  it("no amount on the receipt: nothing to ring there, so no line is drawn", () => {
    const { ctx, inputs } = setup();
    const m = buildBeats(inputs, emptyReviewState()).mismatches.find((x) => x.kind === "amount")!;
    const { container } = render(<MismatchBody items={[{ ...m, receipt: { ...m.receipt, value: "" } }]} ctx={ctx} onChoose={() => {}} onType={() => null} />);
    expect(container.querySelector("#rA")).toBeNull();
    expect(container.querySelector("svg.connector")).toBeNull();
    expect(container.querySelector(".pen-note")).toBeNull();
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
    render(<MismatchBody items={items} ctx={ctx} onChoose={() => {}} onType={() => null} />);
    expect(screen.getByText(/^You entered/).textContent).toBe("You entered ₹45,000. The chat says ₹50,000.");
    expect(screen.queryByText(/^Your receipt says/)).toBeNull();
    expect(screen.getByText("What you entered")).toBeTruthy();
    // the answer is a radio sentence that says the value is the user's own
    expect(screen.getByRole("radio", { name: "₹45,000, as you entered it" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "₹50,000, as in the chat" })).toBeTruthy();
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

describe("the resolved line says only what the report does (final review residual M15)", () => {
  it("receipt chosen: the report page shows the gap (the letters keep the receipt's value and say nothing more)", () => {
    const { ctx, inputs } = setup();
    const m = buildBeats(inputs, emptyReviewState()).mismatches.find((x) => x.kind === "amount")!;
    const after = buildBeats(inputs, chooseMismatch(emptyReviewState(), m, "receipt")).mismatches.find((x) => x.kind === "amount")!;
    const { container } = render(<Resolved m={after} ctx={ctx} />);
    expect(container.textContent).toBe("Using ₹49,999 from your receipt. The chat said ₹50,000; your report page says so.");
    // and it does: the report page's notice
    const view = applyReview(inputs, chooseMismatch(emptyReviewState(), m, "receipt"));
    expect(choiceLines(view.fields, { country: "in", tz: "Asia/Kolkata" } as LocalCase, view.edited)).toContain("You used ₹49,999 from your receipt. The chat said ₹50,000.");
  });

  it("a typed value used over the receipt: the report page and the letters say so, with the receipt as corrected, never the OCR reading", () => {
    // payment mismatches always have the receipt as their source, so the typed side is the receipt today: the item is
    // the corrected-receipt path with the typed side moved to the chat, as the wording would read it
    const { ctx, inputs } = setup();
    const m = buildBeats(inputs, emptyReviewState()).mismatches.find((x) => x.kind === "amount")!;
    const view = applyReview(inputs, emptyReviewState());
    const f = view.fields.find((x) => x.key === "payment.amount")!;
    const s = chooseMismatch(clearMismatch(typeMismatch(emptyReviewState(), overrideFor(f, "45000", view)!, m), m), m, "chat");
    const after = buildBeats(inputs, s).mismatches.find((x) => x.kind === "amount")!;
    const { container } = render(<Resolved m={{ ...after, typed: "chat" }} ctx={ctx} />);
    expect(container.textContent).toBe("Using ₹50,000, which you entered. Your receipt said ₹45,000; your report page and your letters say so.");
    expect(container.textContent).not.toContain("49,999");
  });
});
