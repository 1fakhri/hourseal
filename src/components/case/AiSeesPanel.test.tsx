import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { AiSeesPanel } from "./AiSeesPanel";

const chat = [
  "m1 | 2026-11-20 21:41 +05:30 | [NAME-1]: Pay to [UPI-1] now",
  "m2 | 2026-11-20 21:42 +05:30 | [NAME-2]: Ok",
  "m3 | 2026-11-20 21:43 +05:30 | [NAME-1]: Send the UTR",
].join("\n");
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
    render(<AiSeesPanel chat={chat} receipt={{}} map={map} receiptCount={0} country="in" tz="Asia/Kolkata" victim="Meera Iyer" dateAmbiguous={false} />);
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
    render(<AiSeesPanel chat={chat} receipt={{}} map={map} receiptCount={0} country="in" tz="Asia/Kolkata" victim="Meera Iyer" dateAmbiguous={false} />);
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
