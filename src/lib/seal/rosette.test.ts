import { describe, expect, it } from "vitest";
import { HOURGLASS, PREVIEW_SEED, hexBytes, rosette, rosetteParams, rosetteRings } from "./rosette";

const A = "9f2c4e1ab7d03e6f58c1a2b94d7e0f13c6a85b2e4f91d07a3be6c25f8d140e79";
const B = "1c07d3a95e2f846b0a3e9d71c2b58f06e4a1d9c37b2508f6e13a4c9d82b7f051";

describe("rosette: the seal drawn from the pack's SHA-256", () => {
  it("is deterministic: the same hash and size give the same SVG every time", () => {
    for (const variant of ["full", "stamp", "mark"] as const) {
      const one = rosette(A, { variant, size: 184 });
      const two = rosette(A, { variant, size: 184 });
      expect(two).toEqual(one);
      expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    }
  });

  it("reads each parameter from its byte, as the handoff lists them", () => {
    const b = hexBytes(A);
    const p = rosetteParams(A);
    expect(p.n1).toBe(14 + (b[0] % 11));
    expect(p.l1).toBe(12 + (b[1] % 7));
    expect(p.a1).toBeCloseTo(0.075 + (b[2] / 255) * 0.03, 10);
    expect(p.k).toBe(6 + (b[6] % 7));
    expect(p.rot).toBeCloseTo((b[8] / 255) * Math.PI * 2, 10);
    expect(p.sc).toBe(72 + (b[10] % 4) * 12);
    expect(p.cc).toBe(3 + (b[11] % 3));
    expect(p.m2).toBe(9 + (b[13] % 8));
  });

  it("different hashes give different parameters and a different drawing", () => {
    const pa = rosetteParams(A);
    const pb = rosetteParams(B);
    expect(pb).not.toEqual(pa);
    const differing = (Object.keys(pa) as Array<keyof typeof pa>).filter((k) => pa[k] !== pb[k]);
    expect(differing.length).toBeGreaterThan(6);
    expect(rosette(B, { size: 184 }).paths.map((p) => p.d)).not.toEqual(rosette(A, { size: 184 }).paths.map((p) => p.d));
  });

  it("a single changed byte changes the seal", () => {
    // byte 6 (the core's petals) moved by one: k = 6 + b6 % 7 changes
    const b6 = parseInt(A.slice(12, 14), 16);
    const flipped = A.slice(0, 12) + ((b6 + 1) % 256).toString(16).padStart(2, "0") + A.slice(14);
    expect(rosetteParams(flipped).k).not.toBe(rosetteParams(A).k);
    expect(rosette(flipped, { size: 184 }).paths.map((p) => p.d).join("")).not.toBe(rosette(A, { size: 184 }).paths.map((p) => p.d).join(""));
  });

  it("full has the border, the outer and inner weaves, the core and a centre ring", () => {
    const p = rosetteParams(A);
    const r = rosette(A, { variant: "full", size: 184 });
    expect(r.paths).toHaveLength(2 + p.l1 + p.l2 + (6 + 2 * p.cc) + 1);
    expect(r.paths.filter((x) => x.ink === "ink2")).toHaveLength(p.l2); // the inner weave in guilloche ink
    // stroke 0.55 px at 184 px
    expect(r.paths[2].width).toBeCloseTo((0.55 * 1000) / 184, 2);
  });

  it("stamp has no inner weave (moiré when small)", () => {
    const r = rosette(A, { variant: "stamp", size: 72 });
    expect(r.paths.some((x) => x.ink === "ink2")).toBe(false);
    expect(r.paths[0].width).toBeCloseTo((0.75 * 1000) / 72, 2);
  });

  it("mark is the same for every hash (the logo), with the hourglass cut out", () => {
    const m = rosette(A, { variant: "mark", size: 34 });
    expect(rosette(B, { variant: "mark", size: 34 })).toEqual(m);
    expect(m.hourglass).toBe(HOURGLASS);
    expect(m.paths).toHaveLength(7);
  });

  it("every path is a closed polar trace inside the −500…500 box", () => {
    for (const p of rosette(A, { size: 184 }).paths) {
      const nums = p.d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      expect(Math.max(...nums.map(Math.abs))).toBeLessThanOrEqual(500);
      expect(p.d.startsWith("M")).toBe(true);
    }
  });
});

describe("rosetteRings (moved from EvidenceRail.test.tsx)", () => {
  it("splits the generic rosette into three bands at rail and phone-mark sizes, every line in one band", () => {
    for (const [variant, size] of [
      ["full", 200],
      ["stamp", 40],
    ] as const) {
      const d = rosette(PREVIEW_SEED, { variant, size });
      const bands = rosetteRings(d);
      expect(bands.every((b) => b.length > 0), variant).toBe(true);
      expect(bands.flat()).toHaveLength(d.paths.length);
    }
  });
});
