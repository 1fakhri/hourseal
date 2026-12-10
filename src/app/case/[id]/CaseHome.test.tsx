import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";
import { GoldenHourClock } from "@/components/case/GoldenHourClock";
import { IascPanel } from "./CaseHome";

const PAID = Date.parse("2026-12-08T03:00:27.000Z"); // mid-minute: a per-minute tick would flip up to a minute late
const c: LocalCase = {
  id: "11111111-2222-4333-8444-555555555555",
  country: "id",
  role: "victim",
  tz: "Asia/Jakarta",
  openedAt: new Date(PAID + 60_000).toISOString(),
  scamAt: new Date(PAID).toISOString(),
  scamAtSource: "receipt",
  status: "evidence",
} as LocalCase;

describe("IASC panel title and the clock (F5 M9)", () => {
  afterEach(() => vi.useRealTimers());

  it("flip to 'after the hour' on the same second", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(PAID + 3_600_000 - 2_500); // 2.5 s left in the golden hour
    const { container } = render(
      <>
        <GoldenHourClock c={c} variant="hero" />
        <IascPanel c={c} forms={1} />
      </>,
    );
    const clock = () => container.querySelector("[data-clock=hero]")!.getAttribute("data-phase");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(clock()).toBe("first");
    expect(screen.getByRole("heading", { name: "Report to IASC within the hour" })).toBeTruthy();
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      const titleAfter = screen.queryByRole("heading", { name: "Report to IASC now: it still helps" }) !== null;
      expect(titleAfter, `second ${i}`).toBe(clock() === "after");
    }
    expect(clock()).toBe("after");
  });
});

// U3 (U2 review follow-up): a case-data load that failed leaves the IASC form count unknown, as My cases does. It was
// counted as one form, so one Filed check read "all filed" for a case that has two.
vi.mock("@/components/case/step", async (orig) => ({ ...(await orig<typeof import("@/components/case/step")>()), useCaseData: () => mockData }));
vi.mock("@/components/case/CaseFrame", () => ({
  CaseFrame: ({ children }: { children: (c: LocalCase, update: () => Promise<void>) => React.ReactNode }) => <>{children(mockCase, async () => {})}</>,
}));
let mockData: { state: string; retry: () => void; set: () => void } = { state: "loading", retry: () => {}, set: () => {} };
let mockCase: LocalCase = c;

describe("home: the IASC form count while case data is not ready (U3)", () => {
  afterEach(() => vi.useRealTimers());

  for (const state of ["error", "loading"] as const) {
    it(`case data ${state}: one form marked filed is not "all filed"`, async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(PAID + 2 * 3_600_000);
      mockData = { state, retry: () => {}, set: () => {} };
      mockCase = { ...c, iascFiled: [1] };
      const { CaseHome } = await import("./CaseHome");
      const { container } = render(<CaseHome id={c.id} />);
      const panel = container.querySelector("section[aria-labelledby=iasc-title]")!;
      expect(panel.getAttribute("data-filed")).not.toBe("all");
      expect(screen.queryByRole("checkbox")).toBeNull();
    });
  }
});
