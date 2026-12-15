// V3 final fix F3: a phone shows "Sample case" on every case screen. The top bar's tag is the label at every width: it
// is no longer hidden at 720 px and under (shell.css hides .hide-m there), and it never shrinks away.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { CaseTopBar } from "./CaseTopBar";

const c = { country: "in" as const, openedAt: "2026-12-07T08:00:00.000Z" };

describe("CaseTopBar: the Sample case tag", () => {
  it("a sample case: the tag says Sample case, and is shown on a phone too", () => {
    const { container } = render(<CaseTopBar c={{ ...c, isDemo: true }} name="Meera's case" />);
    const tag = container.querySelector(".sample-tag")!;
    expect(tag.textContent).toBe("Sample case");
    expect(tag).not.toHaveClass("hide-m");
  });
  it("a real case: no tag", () => {
    const { container } = render(<CaseTopBar c={{ ...c, isDemo: false }} name="Meera's case" />);
    expect(container.querySelector(".sample-tag")).toBeNull();
    expect(container.querySelector("header")).not.toHaveClass("topbar-sample");
  });
  it("the bar says it carries the tag (topbar-sample): on the narrowest phones the tag takes the mark's place", () => {
    const { container } = render(<CaseTopBar c={{ ...c, isDemo: true }} name="Meera's case" />);
    expect(container.querySelector("header")).toHaveClass("topbar", "topbar-sample");
  });
});

// the phone's clock beside the tag: after the hour its words are short ("1 h 5 m ago"), so the bar fits at 320 px
describe("CaseTopBar: the phone clock's words after the hour", () => {
  afterEach(() => vi.useRealTimers());
  const after = async (x: { scamAt?: string }) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(Date.parse("2026-12-07T09:05:00.000Z"));
    const r = render(<CaseTopBar c={{ ...c, ...x, isDemo: true }} name="Meera's case" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    return r.container.querySelector(".clock-mini")!;
  };
  it("paid an hour and more ago: the long words say since you paid, the phone's say ago", async () => {
    const clock = await after({ scamAt: "2026-12-07T08:00:00.000Z" });
    expect(clock.querySelector("b")!.textContent).toBe("1 h 5 m");
    expect(clock.querySelector(".long")!.textContent).toBe("since you paid");
    expect(clock.querySelector(".short-m")!.textContent).toBe("ago");
  });
  it("no payment time: the phone's words say since opened", async () => {
    const clock = await after({});
    expect(clock.querySelector(".short-m")!.textContent).toBe("since opened");
  });
});
