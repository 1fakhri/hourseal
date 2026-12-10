import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";
import { IascPanel } from "./IascCard";

// U2 fix round 1, Important 2: the card is done only once every form is filed; before that the countdown stays.
const PAID = Date.parse("2026-12-08T03:00:00.000Z");
const c = {
  id: "11111111-2222-4333-8444-555555555555",
  country: "id",
  role: "victim",
  tz: "Asia/Jakarta",
  openedAt: new Date(PAID + 60_000).toISOString(),
  scamAt: new Date(PAID).toISOString(),
  scamAtSource: "receipt",
  status: "evidence",
} as LocalCase;

const title = () => screen.getByRole("heading", { level: 2 }).textContent;
const timer = () => screen.queryByText(/Report within 60 minutes/);
const panel = (container: HTMLElement) => container.querySelector("section[aria-labelledby=iasc-title]")!;

async function mount(node: React.ReactElement) {
  const r = render(node);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
  return r;
}

describe("IASC card: done only when every form is filed (fix round 1, Important 2)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const fake = () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(PAID + 20 * 60_000); // 40 minutes left
  };

  it("two forms, one filed: still due, the countdown text stays, a Filed check per form", async () => {
    fake();
    const { container } = await mount(<IascPanel c={{ ...c, iascFiled: [1] }} update={async () => {}} forms={2} />);
    expect(title()).toBe("Report to IASC within the hour");
    expect(timer()).not.toBeNull();
    expect(panel(container).getAttribute("data-filed")).toBe("some");
    expect(screen.getByRole("button", { name: "Filed form 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "I've filed form 2" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("two forms, both filed: done", async () => {
    fake();
    const { container } = await mount(<IascPanel c={{ ...c, iascFiled: [1, 2] }} update={async () => {}} forms={2} />);
    expect(title()).toBe("Reported to IASC");
    expect(timer()).toBeNull();
    expect(panel(container).getAttribute("data-filed")).toBe("all");
  });

  it("marking form 1 of 2 saves form 1 only, and the card stays due", async () => {
    fake();
    const update = vi.fn(async () => {});
    await mount(<IascPanel c={c} update={update} forms={2} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "I've filed form 1" }));
    });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ iascFiled: [1] }));
    cleanup();
    await mount(<IascPanel c={{ ...c, iascFiled: [1] }} update={update} forms={2} />);
    expect(title()).toBe("Report to IASC within the hour");
  });

  it("one form: filing it is done; the count still loading is never done and shows no Filed check", async () => {
    fake();
    await mount(<IascPanel c={{ ...c, iascFiled: [1] }} update={async () => {}} forms={1} />);
    expect(title()).toBe("Reported to IASC");
    cleanup();
    await mount(<IascPanel c={{ ...c, iascFiled: [1] }} update={async () => {}} forms={undefined} />);
    expect(title()).toBe("Report to IASC within the hour");
    expect(screen.queryByRole("button", { name: /filed/i })).toBeNull();
  });
});
