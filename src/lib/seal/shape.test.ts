import { describe, expect, it } from "vitest";
import fx from "./__fixtures__/shapes.json";
import { blobPath, HOURGLASS, MARK_PATH, MARK_SEED, nibbles, SEAL_INK, sealShape } from "./shape";

/** A coordinate as parts.py prints it (`f"{v:.2f}"`, a negative zero keeps its sign). */
const f2 = (v: number) => (Object.is(v, -0) ? "-0.00" : v.toFixed(2));
const printed = (s: ReturnType<typeof sealShape>) => s.ticks.map((t) => [f2(t.x1), f2(t.y1), f2(t.x2), f2(t.y2), t.on]);

// The mark and the case seal's edge, ported from build/mockups-v3/src/parts.py: the fixtures are that file's own
// output (scripts/seal-fixtures.py), so the app draws exactly what the founder signed off.
describe("seal shape (parts.py port)", () => {
  it("blobPath reproduces the mockup mark", () => expect(MARK_PATH).toBe(fx.markPath));
  it("blobPath reproduces the case-seal edge", () => expect(blobPath(nibbles(fx.hashIn), 45, 1.7)).toBe(fx.edgeIn));
  it("reads a hash as one nibble per character", () => {
    expect(MARK_SEED).toBe("9c41e07b3fa25d86");
    expect(nibbles("0f9a")).toEqual([0, 15, 9, 10]);
  });
  it("keeps the hourglass of the mockup", () => expect(HOURGLASS).toBe("M-13 -19H13Q13 -9 3 0Q13 9 13 19H-13Q-13 9 -3 0Q-13 -9 -13 -19Z"));
});

// sealring() in parts.py: 64 edge bumps and 64 inner marks, one per hash character (design-direction-v3 §1)
describe("sealShape (sealring port)", () => {
  it("a whole seal: the pressed edge, 64 marks all pressed, the ring, the hourglass and the crack", () => {
    const s = sealShape(fx.hashIn);
    expect(s.edge).toBe(fx.edgeIn);
    expect(s.edge).toBe(fx.seal64.edge);
    expect(s.ticks).toHaveLength(64);
    expect(printed(s)).toEqual(fx.seal64.ticks);
    expect(s.ring).toEqual({ r: 36.5 });
    expect(s.hourglass).toEqual({ d: HOURGLASS, scale: 0.62 });
    expect(s.crack).toBe(fx.crack);
  });

  it("while sealing: the first `upto` marks in hash order, and a plain circle until all 64 are pressed", () => {
    const s = sealShape(fx.hashIn, { upto: 41 });
    expect(s.ticks.filter((t) => t.on)).toHaveLength(41);
    expect(s.ticks.slice(0, 41).every((t) => t.on)).toBe(true);
    expect(s.edge).toBe("M0 -45A45 45 0 1 1 -.01 -45Z");
    expect(s.edge).toBe(fx.seal41.edge);
    expect(printed(s)).toEqual(fx.seal41.ticks);
    expect(sealShape(fx.hashIn, { upto: 63 }).edge).toBe("M0 -45A45 45 0 1 1 -.01 -45Z");
    expect(sealShape(fx.hashIn, { upto: 0 }).ticks.some((t) => t.on)).toBe(false);
  });

  it("a mark's length is its nibble: 0 is the shortest, f the longest", () => {
    const len = (t: { x1: number; y1: number; x2: number; y2: number }) => Math.hypot(t.x2 - t.x1, t.y2 - t.y1);
    const [zero, f] = sealShape("0f".repeat(32)).ticks;
    expect(len(zero)).toBeCloseTo(1.6, 1);
    expect(len(f)).toBeCloseTo(1.6 + 15 * 0.33, 1);
  });

  it("inks: ink while waiting, petrol when it holds, red when broken (no green: the petrol ruling)", () => {
    expect(SEAL_INK).toEqual({ ink: "#0b0c0f", holds: "#0c5563", broken: "#d1291a" });
  });
});
