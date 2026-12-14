import { describe, expect, it } from "vitest";
import { STEPS, stepIndex, stepStates } from "./steps";

describe("the case steps", () => {
  it("are Evidence, Check (review), Report and Seal (pack), in order", () => {
    expect(STEPS.map((s) => s.path)).toEqual(["evidence", "review", "report", "pack"]);
    expect(stepIndex("review")).toBe(1);
  });

  it("follows the step tabs' rule on a step screen (R6 review I2): the screen's own step is never done, a step behind it is", () => {
    // the Seal screen before sealing: the tabs tick Report, so do the checklist and the seal
    expect(stepStates("report", 3)).toEqual(["done", "done", "done", "now"]);
    // back on Evidence with a later status: Evidence is the screen's own step, Check is done
    expect(stepStates("report", 0)).toEqual(["now", "done", "todo", "todo"]);
    // the case home: the step the case is at is the one to do next
    expect(stepStates("review", -1)).toEqual(["done", "now", "todo", "todo"]);
    expect(stepStates("sealed", -1)).toEqual(["done", "done", "done", "done"]);
    expect(stepStates("sealed", 3)).toEqual(["done", "done", "done", "now"]);
  });
});
