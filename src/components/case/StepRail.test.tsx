import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MobileStep } from "./StepRail";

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
});
