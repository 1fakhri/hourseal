import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { AiSeesPanel } from "./AiSeesPanel";

const chat = [
  "m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: Pay to [UPI-1] now",
  "m2 | 2026-11-20 21:42 +05:30 | [NAME-2]: Ok",
  "m3 | 2026-11-20 21:43 +05:30 | [NAME-1]: Send the UTR",
].join("\n");
const CASE = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";
const map: TokenMap = new Map([
  ["[NAME-1]", { kind: "NAME", value: "Rohan Verma" }],
  ["[NAME-2]", { kind: "NAME", value: "Meera Iyer" }],
  ["[UPI-1]", { kind: "UPI", value: "secure.helpdesk.mh@okaxis" }],
]);

/** jsdom lays nothing out: give both panes a size, a parent (so they count as shown) and a settable scrollTop. */
function layOut(el: HTMLElement) {
  let top = 0;
  Object.defineProperty(el, "offsetParent", { configurable: true, get: () => document.body });
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 1000 });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 400 });
  // a real browser fires no scroll event when scrollTop does not change; jsdom fires none at all
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => void (top = v) });
}

/** past the panel's own two-frame clear: three animation frames */
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));

describe("AiSeesPanel scroll sync (F5 M8)", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps mirroring the user's scrolls when the other pane's scroll event never comes", async () => {
    render(<AiSeesPanel body={{ caseId: CASE, country: "in", chat, receipt: {} }} map={map} receiptCount={0} country="in" tz="Asia/Kolkata" victim="Meera Iyer" dateAmbiguous={false} />);
    const ai = screen.getByLabelText("Your chat as sent to the AI");
    const phone = screen.getByLabelText("Your chat on this phone");
    layOut(ai);
    layOut(phone);

    phone.scrollTop = 300;
    fireEvent.scroll(phone);
    expect(ai.scrollTop).toBe(300);
    await frame(); // no scroll event from the AI pane arrives (as when its scrollTop did not actually change)

    phone.scrollTop = 600;
    fireEvent.scroll(phone);
    expect(ai.scrollTop).toBe(600);
    await frame();

    // the stuck path: the mirrored pane's own next scroll must be mirrored back, so the flag set for it has cleared
    ai.scrollTop = 120;
    fireEvent.scroll(ai);
    expect(phone.scrollTop).toBe(120);
  });

  it("the mirrored pane's own echo is not mirrored back", async () => {
    render(<AiSeesPanel body={{ caseId: CASE, country: "in", chat, receipt: {} }} map={map} receiptCount={0} country="in" tz="Asia/Kolkata" victim="Meera Iyer" dateAmbiguous={false} />);
    const ai = screen.getByLabelText("Your chat as sent to the AI");
    const phone = screen.getByLabelText("Your chat on this phone");
    layOut(ai);
    layOut(phone);
    phone.scrollTop = 300;
    fireEvent.scroll(phone);
    phone.scrollTop = 310; // the user keeps scrolling before the echo arrives
    fireEvent.scroll(ai); // the echo of the mirror
    expect(phone.scrollTop).toBe(310);
  });
});

// U8 item 1 (mock-judge round 1): a full-page screenshot taken without scrolling showed the "Sent to the AI" column with
// the real values struck through, and that column's page text held them (<s> did). The struck value is now drawn by CSS
// only, the label is the text from the first frame, the morph also starts after a fallback delay, Replay reruns it,
// and "Show the exact text sent" shows the request body word for word.
describe("What the AI sees: the sent column proves the claim in any view (U8)", () => {
  const fx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
  const ocr = JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__/upi-receipt.ocr.json"), "utf8")) as OcrResult;
  // the India demo, built exactly as the evidence step builds it
  function demo() {
    const parsed = parseWhatsAppExport(fx("android-in.txt"), { tz: "Asia/Kolkata" });
    const map: TokenMap = new Map();
    const req = buildAiRequest({ caseId: CASE, country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [parseReceipt(ocr, "IN")], victim: "Meera Iyer", map });
    const view = render(
      <AiSeesPanel body={req.body} map={map} receiptCount={1} country="in" tz="Asia/Kolkata" victim="Meera Iyer" dateAmbiguous={false} raws={req.chat.raws} />,
    );
    return { req, map, view };
  }
  const panel = () => screen.getByRole("region", { name: "What the AI sees" });
  const sentText = () => screen.getByTestId("ai-sent").textContent ?? "";
  // React commits (and starts the morph's interval) at the end of each act: time passes in small steps
  const tick = (ms: number) => {
    for (let t = 0; t < ms; t += 50) act(() => vi.advanceTimersByTime(50));
  };
  const struck = () => document.querySelectorAll('[data-testid="ai-sent"] [data-raw]').length;
  let reduce = false;
  beforeEach(() => {
    reduce = false;
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
    // a page that is never scrolled to the panel: the observer never reports it in view
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("the sent column's text is the labels, before and after the morph, and no identifier the token map holds", () => {
    const { map } = demo();
    // jsdom has no innerText; textContent holds every text node (innerText's too), so it is the stricter check. The
    // e2e reads innerText in a real browser (checkAiSees)
    const check = () => {
      const text = sentText();
      expect(text).toContain("[UPI-1]");
      expect(text).toContain("[ACC-1]");
      for (const [tok, { value }] of map) expect(text, tok).not.toContain(value);
    };
    expect(panel()).toHaveAttribute("data-state", "animating");
    check();
    expect(struck()).toBeGreaterThan(0); // the real values are still drawn, struck through
    tick(20_000);
    expect(panel()).toHaveAttribute("data-state", "done");
    expect(struck()).toBe(0);
    check();
  });

  it("the struck value is decoration only: hidden from assistive tech and not text", () => {
    demo();
    const els = document.querySelectorAll('[data-testid="ai-sent"] [data-raw]');
    expect(els.length).toBeGreaterThan(0);
    for (const el of els) {
      expect(el.getAttribute("aria-hidden")).toBe("true");
      expect(el.textContent).toBe("");
    }
  });

  it("starts the morph after the fallback delay when the panel is never seen", () => {
    demo();
    tick(8_000);
    expect(panel()).toHaveAttribute("data-state", "animating");
    expect(screen.queryByTestId("ai-hidden-count")).toBeNull();
    tick(12_000);
    expect(panel()).toHaveAttribute("data-state", "done");
    expect(screen.getByTestId("ai-hidden-count")).toHaveTextContent(/^\d+ details hidden$/);
  });

  it("Replay reruns the morph from the struck state", () => {
    demo();
    tick(20_000);
    const done = screen.getByTestId("ai-hidden-count").textContent;
    fireEvent.click(screen.getAllByRole("button", { name: "Replay" })[0]);
    expect(panel()).toHaveAttribute("data-state", "animating");
    expect(struck()).toBeGreaterThan(0);
    tick(5_000);
    expect(panel()).toHaveAttribute("data-state", "done");
    expect(struck()).toBe(0);
    expect(screen.getByTestId("ai-hidden-count").textContent).toBe(done);
  });

  it("reduced motion: Replay shows the labels at once", () => {
    reduce = true;
    demo();
    tick(20_000);
    expect(panel()).toHaveAttribute("data-state", "done");
    fireEvent.click(screen.getAllByRole("button", { name: "Replay" })[0]);
    expect(panel()).toHaveAttribute("data-state", "done");
    expect(struck()).toBe(0);
  });

  it('"Show the exact text sent" is closed at first and holds the request body, word for word', () => {
    const { req } = demo();
    const summary = screen.getByText("Show the exact text sent");
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect(screen.getByTestId("ai-exact").textContent).toBe(JSON.stringify(req.body, null, 2));
  });
});

// v3 evidence.html: the panel is `.compare`, two chat panes (each a depicted artefact) under their pane heads; in the
// sent pane every label is a `.lbl` chip in the mono face (ruling R4: the petrol tint).
describe("What the AI sees: the v3 compare panes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("two panes, 'On your phone' and 'Sent to the AI', each a chat artefact; labels are .lbl chips, real values are not", () => {
    const { container } = render(<AiSeesPanel body={{ caseId: CASE, country: "in", chat, receipt: {} }} map={map} receiptCount={0} country="in" tz="Asia/Kolkata" victim="Meera Iyer" dateAmbiguous={false} />);
    // React commits (and starts the morph's interval) at the end of each act: time passes in small steps
    for (let ms = 0; ms < 20_000; ms += 50) act(() => vi.advanceTimersByTime(50));
    const compare = container.querySelector(".compare")!;
    expect(compare).not.toBeNull();
    const heads = [...compare.querySelectorAll(".pane-h")].map((h) => h.firstChild?.textContent?.trim());
    expect(heads).toEqual(["On your phone", "Sent to the AI"]);
    const phone = screen.getByTestId("ai-phone");
    const sent = screen.getByTestId("ai-sent");
    expect(phone.querySelector(".chat[data-artefact]")).not.toBeNull();
    expect(sent.querySelector(".chat[data-artefact]")).not.toBeNull();
    const chips = [...sent.querySelectorAll(".lbl")];
    expect(chips.map((x) => x.textContent)).toContain("[UPI-1]");
    for (const x of chips) expect(x.textContent).toMatch(/^\[[A-Z]+-\d+\]$/);
    expect(sent.textContent).not.toContain("secure.helpdesk.mh@okaxis");
    expect(phone.querySelector(".lbl")).toBeNull();
    expect(phone.textContent).toContain("secure.helpdesk.mh@okaxis");
    // the video's App finding 4: the note says only the labelled text is sent, then what the free plan means for it
    const note = container.querySelector(".ai-note")!.textContent!;
    expect(note).toMatch(/^Only the text under "Sent to the AI" goes to the AI, Google Gemini, with labels in place of /);
    expect(note).toContain("Google may use that labelled text to improve its products; it never gets the real values behind the labels.");
    expect(note).not.toContain("the text we send");
  });
});
