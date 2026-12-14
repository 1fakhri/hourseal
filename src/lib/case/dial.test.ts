import { describe, expect, it } from "vitest";
import fx from "@/lib/seal/__fixtures__/shapes.json";
import { dialTicks, piePath } from "./dial";

// The golden-hour dial and the top bar's pie, ported from parts.py (dial_svg, pie); fixtures from scripts/seal-fixtures.py.
describe("golden-hour dial geometry", () => {
  it("piePath(47) matches the mockup pie", () => expect(piePath(47)).toBe(fx.pie47));

  it("dialTicks(47) has 13 spent of 60 and matches the mockup coordinates", () => {
    const t = dialTicks(47, true);
    expect(t).toHaveLength(60);
    expect(t.filter((x) => x.spent)).toHaveLength(13);
    expect(t.map((x) => [x.x1, x.y1, x.x2, x.y2].map((n) => n.toFixed(2)))).toEqual(fx.dial47.map((r) => r.slice(0, 4).map((n) => (n as number).toFixed(2))));
    // the spent marks are the pale ones of the mockup, the majors every 15 minutes
    expect(t.map((x) => (x.spent ? "#d3d6dd" : "#0b0c0f"))).toEqual(fx.dial47.map((r) => r[4]));
    expect(t.filter((x) => x.major).map((x) => x.width)).toEqual([3.2, 3.2, 3.2, 3.2]);
  });

  it("after the golden hour every tick is spent and the pie is empty", () => {
    expect(dialTicks(0, true).every((x) => x.spent)).toBe(true);
    expect(piePath(0)).toBe("");
  });

  it("a full hour left: no tick spent, the pie a whole disc", () => {
    expect(dialTicks(60, true).some((x) => x.spent)).toBe(false);
    expect(piePath(60)).toMatch(/^M0 0V-9A9 9 0 1 1 /);
  });
});
