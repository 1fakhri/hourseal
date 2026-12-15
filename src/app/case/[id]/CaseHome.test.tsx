import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";
import { GoldenHourDial } from "@/components/case/GoldenHourDial";
import { CaseHome, IascPanel } from "./CaseHome";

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

describe("IASC panel title and the dial (F5 M9)", () => {
  afterEach(() => vi.useRealTimers());

  it("flip to 'after the hour' on the same second", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(PAID + 3_600_000 - 2_500); // 2.5 s left in the golden hour
    const { container } = render(
      <>
        <GoldenHourDial c={c} />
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
      const titleAfter = screen.queryByRole("heading", { name: "Report to IASC now. It still helps" }) !== null;
      expect(titleAfter, `second ${i}`).toBe(clock() === "after");
    }
    expect(clock()).toBe("after");
  });
});

describe("GoldenHourDial (design-direction-v3 §7, ruling R3)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const at = async (ms: number) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(PAID + ms);
    const r = render(<GoldenHourDial c={{ ...c, country: "in", tz: "Asia/Kolkata" }} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    return r;
  };
  const ticks = (container: HTMLElement) => [...container.querySelectorAll(".dial svg line")];
  const spent = (container: HTMLElement) => ticks(container).filter((l) => l.classList.contains("spent")).length;

  it("in the hour: 60 ink and pale marks (hidden from assistive tech), the time left and its words in the centre", async () => {
    const { container } = await at(13 * 60_000 + 50_000); // 46:x left
    const svg = container.querySelector(".dial svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(ticks(container)).toHaveLength(60);
    expect(spent(container)).toBe(13);
    expect(screen.getByRole("timer").textContent).toMatch(/^46:\d{2}$/);
    expect(container.querySelector(".dial-c > span")!.textContent).toBe("left in the golden hour");
  });

  it("after the hour: every mark spent, no red, and the since-paid wording", async () => {
    const { container } = await at(2 * 3_600_000);
    expect(spent(container)).toBe(60);
    expect(container.querySelector("[data-clock=hero]")!.getAttribute("data-phase")).toBe("after");
    expect(container.querySelector(".dial-c > span")!.textContent).toBe("since you paid");
    expect(container.innerHTML).not.toMatch(/d1291a|text-red|text-pen/i);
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
      const { container } = render(<CaseHome id={c.id} />);
      const panel = container.querySelector("section[aria-labelledby=iasc-title]")!;
      expect(panel.getAttribute("data-filed")).not.toBe("all");
      expect(screen.queryByRole("checkbox")).toBeNull();
    });
  }
});

describe("home: India, the call block and the next step (v3 case-home.html)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const india: LocalCase = { ...c, country: "in", tz: "Asia/Kolkata", iascFiled: undefined };
  const mount = (x: LocalCase) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(PAID + 10 * 60_000);
    mockData = { state: "loading", retry: () => {}, set: () => {} };
    mockCase = x;
    return render(<CaseHome id={x.id} />);
  };

  it("not called: the call is the H1 and the call block holds the one primary", () => {
    const { container } = mount(india);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Call 1930 now. Your bank can still hold the money.");
    expect(container.querySelectorAll(".dial svg line")).toHaveLength(60);
    expect(container.querySelector(".dial svg")!.getAttribute("aria-hidden")).toBe("true");
    const block = container.querySelector(".call-block")!;
    expect(block.textContent).toContain("National cyber-fraud helpline");
    expect(block.querySelector(".phone-num")!.textContent).toBe("1930");
    const call = screen.getByRole("link", { name: "Call 1930" });
    expect(call).toHaveAttribute("href", "tel:1930");
    expect(call.className).toMatch(/(^|\s)btn-primary(\s|$)/);
    expect(screen.getByRole("button", { name: "I've called 1930" }).className).toMatch(/(^|\s)btn-quiet(\s|$)/);
    // one filled action: the next step waits as a line button
    expect(screen.getByRole("heading", { name: "Next step, 1 of 4" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add your evidence" }).className).toMatch(/(^|\s)btn-line(\s|$)/);
    expect(container.querySelectorAll("main .btn-primary, .btn-primary").length).toBe(1);
  });

  it("called: the call block hides and the next step holds the primary", () => {
    const { container } = mount({ ...india, calledAt: new Date(PAID + 5 * 60_000).toISOString() });
    expect(container.querySelector(".call-block")).toBeNull();
    expect(screen.queryByRole("link", { name: "Call 1930" })).toBeNull();
    expect(screen.getByText(/^You called 1930 at/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Next step, 1 of 4" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add your evidence" }).className).toMatch(/(^|\s)btn-primary(\s|$)/);
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toMatch(/^Call 1930 now/);
  });

  it("What's due is a step list: the portal waits for the call, the bank letter counts down", () => {
    const { container } = mount(india);
    const rows = [...container.querySelectorAll("ul.steplist > li")];
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector("b")!.textContent).toBe("Register on the portal within 24 hours of your 1930 call");
    expect(rows[0].querySelector(".st")!.textContent).toBe("After your call");
    expect(rows[1].querySelector("b")!.textContent).toMatch(/^Send the letter to your bank by /);
    expect(rows[1].querySelector(".st")!.textContent).toMatch(/left$/);
  });

  // V3 final fix F3: on a phone nothing else says "sample" near the call; the call block says it, the call still works
  it("a sample case: the call block says plainly it is a sample, and the call still dials 1930", () => {
    const { container } = mount({ ...india, isDemo: true });
    const block = container.querySelector(".call-block")!;
    expect(block.querySelector(".sample-call")!.textContent).toBe("This is a sample case. In a real case you would call 1930 now.");
    expect(screen.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  });
  it("a real case: no sample line", () => {
    const { container } = mount(india);
    expect(container.querySelector(".sample-call")).toBeNull();
    expect(container.textContent).not.toContain("sample case");
  });
  it("an Indonesia sample case: the IASC panel says it is a sample; the website link stays", () => {
    const { container } = mount({ ...c, iascFiled: undefined, isDemo: true });
    expect(container.querySelector(".call-block .sample-call")!.textContent).toBe("This is a sample case. In a real case you would report to IASC now.");
    expect(screen.getByRole("link", { name: /^Open the IASC website/ })).toHaveAttribute("href", "https://iasc.ojk.go.id");
  });

  it("Indonesia: the IASC panel is a well with the website as a line button; the next step is the primary", () => {
    const { container } = mount({ ...c, iascFiled: undefined });
    expect(container.querySelector(".call-block")).not.toBeNull();
    const site = screen.getByRole("link", { name: /^Open the IASC website/ });
    expect(site.className).toMatch(/(^|\s)btn-line(\s|$)/);
    expect(site.querySelector("svg.icon")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Add your evidence" }).className).toMatch(/(^|\s)btn-primary(\s|$)/);
    expect(container.textContent).not.toContain("1930");
  });
});
