// U4 item 9: the "Who are you in this chat?" picker lands in a clean place when it appears waiting for an answer: its
// question just under the sticky header (the file list wholly above it), instantly under reduced motion; an answered
// picker (the demo's) never moves the page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ChatSlot } from "@/lib/case/data";
import { VictimPicker } from "./EvidenceScreen";

const chat = (victim?: string): ChatSlot => ({
  fileId: "f1",
  messages: [],
  senders: ["Mumbai Cyber Cell", "Meera Iyer"],
  dateOrder: "dmy",
  ambiguous: false,
  orderChosen: true,
  mediaCount: 0,
  ...(victim ? { victim } : {}),
});

describe("VictimPicker landing (U4 item 9)", () => {
  let scrollTo: ReturnType<typeof vi.fn>;
  const reduce = (on: boolean) =>
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && q.includes("reduced-motion"), media: q, addEventListener() {}, removeEventListener() {} }));
  beforeEach(() => {
    scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    document.body.innerHTML = "";
  });
  afterEach(() => vi.unstubAllGlobals());

  function mount(victim?: string, headerHeight = 106) {
    const header = document.createElement("header");
    header.style.position = "sticky";
    header.getBoundingClientRect = () => ({ height: headerHeight, top: 0, bottom: headerHeight, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON() {} });
    document.body.appendChild(header);
    Object.defineProperty(window, "scrollY", { value: 400, configurable: true });
    const spy = vi.spyOn(HTMLFieldSetElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 700, bottom: 900, height: 200, left: 0, right: 0, width: 0, x: 0, y: 700, toJSON() {} });
    const r = render(<VictimPicker chat={chat(victim)} role="victim" onChoose={() => {}} />);
    spy.mockRestore();
    return r;
  }

  it("waiting for an answer: its question lands 16 px under the sticky header, smoothly", () => {
    reduce(false);
    mount();
    expect(screen.getByRole("group", { name: "Who are you in this chat?" })).toBeTruthy();
    // 700 (its top on screen) + 400 (scrolled) - 106 (header) - 16
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 978, behavior: "smooth" });
  });

  it("under reduced motion it jumps, without animating", () => {
    reduce(true);
    mount();
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 978, behavior: "auto" });
  });

  it("already answered (the demo's victim, an earlier answer): the page does not move", () => {
    reduce(false);
    mount("Meera Iyer");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("waits until nothing above it still changes height (a receipt still being read), then lands once", () => {
    reduce(false);
    const spy = vi.spyOn(HTMLFieldSetElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 700, bottom: 900, height: 200, left: 0, right: 0, width: 0, x: 0, y: 700, toJSON() {} });
    const header = document.createElement("header");
    header.style.position = "sticky";
    header.getBoundingClientRect = () => ({ height: 106, top: 0, bottom: 106, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON() {} });
    document.body.appendChild(header);
    Object.defineProperty(window, "scrollY", { value: 400, configurable: true });
    const { rerender } = render(<VictimPicker chat={chat()} role="victim" onChoose={() => {}} settled={false} />);
    expect(scrollTo).not.toHaveBeenCalled();
    rerender(<VictimPicker chat={chat()} role="victim" onChoose={() => {}} settled />);
    rerender(<VictimPicker chat={chat()} role="victim" onChoose={() => {}} settled />);
    spy.mockRestore();
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 978, behavior: "smooth" });
  });

  it("once only: answering it and re-rendering never scrolls again", () => {
    reduce(false);
    const { rerender } = mount();
    rerender(<VictimPicker chat={chat("Meera Iyer")} role="victim" onChoose={() => {}} />);
    rerender(<VictimPicker chat={chat()} role="victim" onChoose={() => {}} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
