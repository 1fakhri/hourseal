import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MobileStep, StepRail } from "./StepRail";

// The phone's step line reads from t.shell.stepOf / nextOf (Task 1 fix round 1, finding 4).
describe("MobileStep", () => {
  const line = (status: "evidence" | "review" | "report" | "sealed", at?: "evidence" | "review" | "report" | "pack") =>
    render(<MobileStep c={{ status }} at={at} />).container.querySelector(".mstep > span")!.textContent;

  it("on a step screen: the step's name and where it is", () => {
    expect(line("review", "review")).toBe("Check, step 2 of 4");
    expect(line("evidence", "evidence")).toBe("Evidence, step 1 of 4");
  });
  it("on the case home: the step to do next, or every step done", () => {
    expect(line("report")).toBe("Report is next, step 3 of 4");
    expect(line("sealed")).toBe("All 4 steps done");
  });

  // Task 9a, carried item 4: on the Seal screen of a sealed case the phone's line shows Seal done, as the rail does
  it("on the Seal screen of a sealed case: Seal is checked, its bar current", () => {
    const { container } = render(<MobileStep c={{ status: "sealed" }} at="pack" />);
    expect(container.querySelector(".mstep > span")!.textContent).toBe("Seal, step 4 of 4");
    expect(container.querySelector('.mstep svg[role="img"][aria-label="Done"]')).not.toBeNull();
    expect([...container.querySelectorAll(".mstep .bar i")].map((i) => i.className)).toEqual(["d", "d", "d", "n"]);
  });
  it("while sealing (not sealed yet): no check", () => {
    const { container } = render(<MobileStep c={{ status: "report" }} at="pack" />);
    expect(container.querySelector('.mstep svg[aria-label="Done"]')).toBeNull();
  });
});

// V3 Task 7 fix round 1 (sealed.html): on the Seal screen of a sealed case the Seal row is the current step and done,
// with its check, as Evidence, Check and Report are
describe("StepRail: a sealed case", () => {
  const rows = (status: "report" | "sealed", at: "report" | "pack") =>
    [...render(<StepRail c={{ id: "c1", status, isDemo: false }} at={at} />).container.querySelectorAll(".rail-steps > li")];

  it("on the Seal screen: Seal is current and checked, and every step before it is checked", () => {
    const li = rows("sealed", "pack");
    expect(li.map((l) => l.querySelector("svg[aria-label]") !== null)).toEqual([true, true, true, true]);
    expect(li[3].querySelector('[aria-current="step"]')).not.toBeNull();
    expect(li[3]).toHaveClass("now");
  });

  it("sealing (not sealed yet): Seal is current, with no check", () => {
    const li = rows("report", "pack");
    expect(li[3].querySelector('[aria-current="step"]')).not.toBeNull();
    expect(li[3].querySelector("svg[aria-label]")).toBeNull();
  });
});
