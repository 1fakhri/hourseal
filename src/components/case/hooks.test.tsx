// V3 final fix F1: a case saved from one screen reaches every case screen on display for the same case (the Seal
// screen's "sealed" reaches the case home the user went back to while the timestamp authority was still answering).
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { LocalCase } from "@/lib/store/db";

const base: LocalCase = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-12-07T08:00:00.000Z", isDemo: true, status: "report" };
let stored: LocalCase = base;
vi.mock("@/lib/store/db", async (orig) => ({
  ...(await orig<typeof import("@/lib/store/db")>()),
  getCase: vi.fn(async (id: string) => (id === stored.id ? stored : undefined)),
  saveCase: vi.fn(async (c: LocalCase) => {
    stored = c;
  }),
}));
const { useLocalCase } = await import("./hooks");

let saver: ((c: LocalCase) => Promise<void>) | null = null;
const keepSaver = (f: (c: LocalCase) => Promise<void>) => {
  saver = f;
};
function Status({ id, label, onSaver }: { id: string; label: string; onSaver?: (f: (c: LocalCase) => Promise<void>) => void }) {
  const lc = useLocalCase(id);
  const update = lc.update;
  useEffect(() => onSaver?.(update), [onSaver, update]);
  return <p data-testid={label}>{lc.state === "ready" ? lc.c.status : lc.state}</p>;
}

describe("useLocalCase: a save reaches every screen showing the case", () => {
  it("the Seal screen saves sealed: the case home on display says sealed, without a reload", async () => {
    stored = base;
    render(
      <>
        <Status id="c1" label="home" />
        <Status id="c1" label="seal" onSaver={keepSaver} />
        <Status id="c2" label="other" />
      </>,
    );
    await act(async () => {});
    expect(screen.getByTestId("home").textContent).toBe("report");
    await act(async () => {
      await saver!({ ...base, status: "sealed" });
    });
    expect(screen.getByTestId("seal").textContent).toBe("sealed");
    expect(screen.getByTestId("home").textContent).toBe("sealed");
    expect(screen.getByTestId("other").textContent).toBe("missing");
  });
});
