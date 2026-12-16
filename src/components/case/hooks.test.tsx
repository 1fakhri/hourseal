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

// Fix wave 15 Dec: a blank loading frame (the top bar without the case's name and clock) flashed between Evidence and
// Check while the new screen read the case from the device again. A screen opened on a case this tab already showed
// starts from that copy, then reads the store, which wins.
describe("useLocalCase: the next screen starts from the case already shown", () => {
  it("renders ready on its first frame, then takes the stored copy", async () => {
    stored = base;
    const first = render(<Status id="c1" label="evidence" />);
    await act(async () => {});
    expect(screen.getByTestId("evidence").textContent).toBe("report");
    first.unmount();

    stored = { ...base, status: "sealed" };
    render(<Status id="c1" label="check" />);
    // the first frame: the copy the last screen showed, never "loading"
    expect(screen.getByTestId("check").textContent).toBe("report");
    await act(async () => {});
    expect(screen.getByTestId("check").textContent).toBe("sealed");
  });

  it("a case never shown in this tab still loads first", async () => {
    render(<Status id="c9" label="fresh" />);
    expect(screen.getByTestId("fresh").textContent).toBe("loading");
    await act(async () => {});
    expect(screen.getByTestId("fresh").textContent).toBe("missing");
  });
});
