// U10 item 4 (mock-judge round 2, fix item 5): the Indonesian extraction took the tester up to about 37 s while the
// line said "This takes about 10 seconds." By design a slow model may still answer up to 20 s + 12 s after the call
// starts (then the rules fill in), so after 15 s the line says so instead of promising 10 seconds.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { ExtractTakes, SLOW_AFTER_MS } from "./ExtractTakes";

describe("the extraction wait line", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("says about 10 seconds at first, then after 15 s that the AI is slow and the receipt fills in", () => {
    expect(SLOW_AFTER_MS).toBe(15_000);
    render(<ExtractTakes />);
    const line = screen.getByText("This takes about 10 seconds.");
    expect(line).toHaveAttribute("aria-live", "polite");
    act(() => vi.advanceTimersByTime(SLOW_AFTER_MS - 1));
    expect(screen.getByText("This takes about 10 seconds.")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("This takes about 10 seconds.")).toBeNull();
    expect(screen.getByText("Still working. The AI is slow right now; we'll fill what we can from your receipt if it doesn't answer.")).toHaveAttribute("aria-live", "polite");
  });

  it("starts over for each extraction (a fresh mount)", () => {
    const { unmount } = render(<ExtractTakes />);
    act(() => vi.advanceTimersByTime(SLOW_AFTER_MS));
    unmount();
    render(<ExtractTakes />);
    expect(screen.getByText("This takes about 10 seconds.")).toBeTruthy();
  });
});
