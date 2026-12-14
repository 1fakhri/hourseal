import { describe, expect, it } from "vitest";
import fx from "./__fixtures__/shapes.json";
import { blobPath, HOURGLASS, MARK_PATH, MARK_SEED, nibbles } from "./shape";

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
