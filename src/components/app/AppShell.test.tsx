// V3 final fix M3: on a step-to-step navigation the new screen's heading takes the focus (tabIndex -1), so a screen
// reader lands on the new page; never on the first screen of a visit, and never with a scroll.
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { AppShell } from "./AppShell";

const screenAt = (path: string, title: string) => {
  window.history.pushState(null, "", path);
  return render(
    <AppShell top={<header />}>
      <h1>{title}</h1>
      <button type="button">Next</button>
    </AppShell>,
  );
};

describe("AppShell: focus on a step change", () => {
  it("the first screen keeps the page's focus; the next screen's H1 takes it", () => {
    const first = screenAt("/case/c1/evidence", "Add your evidence");
    expect(document.activeElement).toBe(document.body);
    first.unmount();
    screenAt("/case/c1/review", "Check");
    const h1 = document.querySelector("h1")!;
    expect(h1.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(h1);
  });
  it("the same screen shown again on the same path: the focus is left alone", () => {
    const a = screenAt("/case/c2/report", "Your report");
    a.unmount();
    document.body.focus();
    screenAt("/case/c2/report", "Your report");
    expect(document.activeElement).toBe(document.body);
  });
});
