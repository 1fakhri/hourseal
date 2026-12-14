// The seal shape of HourSeal v3 (design-direction-v3 §1), ported from build/mockups-v3/src/parts.py: a pressed wax seal
// whose edge is a fingerprint. The mark is the same blob from a fixed seed, with the hourglass in its middle. Pure and
// deterministic: the same input gives the same path string as the mockup generator, to the character (shape.test.ts).

/** The hourglass inside the mark and the case seal (a 26 x 38 glyph around the origin). */
export const HOURGLASS = "M-13 -19H13Q13 -9 3 0Q13 9 13 19H-13Q-13 9 -3 0Q-13 -9 -13 -19Z";

/** The fixed seed the brand mark's edge is pressed from. */
export const MARK_SEED = "9c41e07b3fa25d86";

/** One value 0..15 per hex character. */
export function nibbles(hex: string): number[] {
  return [...hex].map((c) => parseInt(c, 16));
}

/** Python's `f"{v:.2f}"`: a negative value that rounds to zero keeps its sign ("-0.00"). */
function f2(v: number): string {
  return Object.is(v, -0) ? "-0.00" : v.toFixed(2);
}

/**
 * A closed smooth outline with one bump per value (parts.py `blob_path`). Even points sit at `base` plus or minus `amp`
 * by their value; odd points sit high, so the edge reads as pressed wax. Catmull-Rom through the points as cubic
 * Béziers, two decimals.
 */
export function blobPath(vals: number[], base = 44, amp = 3.5): string {
  const n = vals.length;
  const pts = vals.map((x, i): [number, number] => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const r = i % 2 === 0 ? base + (x / 15 - 0.5) * amp * 2 : base + amp * 0.9;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  const at = (i: number) => pts[((i % n) + n) % n];
  let d = `M${f2(pts[0][0])} ${f2(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f2(c1[0])} ${f2(c1[1])} ${f2(c2[0])} ${f2(c2[1])} ${f2(p2[0])} ${f2(p2[1])}`;
  }
  return d + "Z";
}

/** The brand mark's edge: the seed's 16 nibbles twice (32 bumps), at the mockup's base and amplitude. */
export const MARK_PATH = blobPath([...nibbles(MARK_SEED), ...nibbles(MARK_SEED)].slice(0, 32));
