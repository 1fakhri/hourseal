// The seal and stamp generator (handoff "Seal and stamp generator"; ported from build/mockups/src/shared.js HS.rosette).
// Pure: the pack's SHA-256 (hex) picks every curve parameter, so the same hash always draws the same seal, the way
// every banknote series has its own guilloche. No DOM: the paths are strings in a −500…500 viewBox.

const TAU = Math.PI * 2;

export type RosetteVariant = "full" | "stamp" | "mark";

export type RosetteParams = {
  /** lobes in the outer weave */ n1: number;
  /** lines in the outer weave */ l1: number;
  /** outer amplitude */ a1: number;
  /** petals of the inner weave envelope */ n2: number;
  /** lines in the inner weave */ l2: number;
  /** inner amplitude */ a2: number;
  /** petals of the core */ k: number;
  /** core pen distance */ dk: number;
  /** rotation (radians) */ rot: number;
  /** frequency modulation of the inner weave */ tw: number;
  /** crimps in the border */ sc: number;
  /** copies of the core curve */ cc: number;
  /** petals of the outer envelope */ pe: number;
  /** lobes in the inner weave */ m2: number;
};

export type RosettePath = {
  d: string;
  /** "ink": the seal's ink (brand); "ink2": the guilloche ink (the inner weave) */
  ink: "ink" | "ink2";
  /** stroke width in viewBox units */
  width: number;
  /** draw-in delay (s), for the one orchestrated motion on the Sealed page */
  delay: number;
};

export type RosetteDrawing = {
  variant: RosetteVariant;
  params: RosetteParams;
  paths: RosettePath[];
  /** the mark only: the hourglass cut out of the line work (negative space) */
  hourglass?: string;
  /** full and stamp: where the second and third rings start in `paths` (set by the builder, so the split never drifts) */
  bands?: [number, number];
};

/** The hourglass the logo mark cuts out of its line work. */
export const HOURGLASS = "M-210 -330H210L45 -30V30L210 330H-210L-45 30V-30Z";
/** The mark's fixed seed (the logo is the same everywhere). */
export const MARK_SEED = "00";

/** Hex → bytes; at least 14 (a shorter seed repeats), so every parameter has a byte. */
export function hexBytes(hex: string): number[] {
  const clean = hex.replace(/[^0-9a-f]/gi, "");
  const b: number[] = [];
  for (let i = 0; i + 1 < clean.length; i += 2) b.push(parseInt(clean.slice(i, i + 2), 16));
  if (!b.length) b.push(0);
  const given = b.length;
  for (let i = given; i < 14; i++) b.push(b[i % given]);
  return b;
}

/** Hash bytes pick the curve parameters (handoff: n1 = 14 + b0 % 11, …). Same hash, same seal. */
export function rosetteParams(hex: string): RosetteParams {
  const b = hexBytes(hex);
  return {
    n1: 14 + (b[0] % 11),
    l1: 12 + (b[1] % 7),
    a1: 0.075 + (b[2] / 255) * 0.03,
    n2: 4 + (b[3] % 6),
    l2: 10 + (b[4] % 6),
    a2: 0.06 + (b[5] / 255) * 0.03,
    k: 6 + (b[6] % 7),
    dk: 0.7 + (b[7] / 255) * 0.6,
    rot: (b[8] / 255) * TAU,
    tw: (b[9] / 255 - 0.5) * 1.2,
    sc: 72 + (b[10] % 4) * 12,
    cc: 3 + (b[11] % 3),
    pe: 3 + (b[12] % 5),
    m2: 9 + (b[13] % 8),
  };
}

/** One closed polar curve r(t) (r in units of the 500 radius), rotated by `rot`, as an SVG path. */
function trace(rf: (t: number) => number, rot: number, steps: number): string {
  let d = "";
  for (let s = 0; s <= steps; s++) {
    const t = (s / steps) * TAU;
    const r = rf(t) * 500;
    d += (s ? "L" : "M") + (r * Math.cos(t + rot)).toFixed(1) + " " + (r * Math.sin(t + rot)).toFixed(1);
  }
  return d;
}

/**
 * The seal's paths.
 * - `full` (120 px and up): a 2-line crimped border, the outer weave in brand ink, the frequency-modulated inner
 *   weave in guilloche ink, a core flower and a centre ring.
 * - `stamp` (under 120 px): a sparse border, a ring, half the outer lines, a 6-line core and a centre ring (no inner
 *   weave: it turns to moiré when small).
 * - `mark`: the logo, a fixed seed, 6 lobed lines and a border, with the hourglass cut out.
 * `size` is the rendered width in px: it sets the stroke (`px` × 1000 / size) and how finely the curves are traced
 * (a 34 px mark needs far fewer points than a 184 px seal), so the same hash and size always give the same SVG.
 */
export function rosette(hex: string, { variant = "full", size, px }: { variant?: RosetteVariant; size: number; px?: number }): RosetteDrawing {
  const p = rosetteParams(variant === "mark" ? MARK_SEED : hex);
  const strokePx = px ?? (variant === "mark" ? 1.1 : variant === "stamp" ? 0.75 : 0.55);
  const sw = (strokePx * 1000) / Math.max(1, size);
  const fine = Math.min(1, Math.max(0.2, size / 360));
  const n = (base: number) => Math.max(48, Math.round(base * fine));
  const paths: RosettePath[] = [];
  const add = (d: string, ink: RosettePath["ink"], delay: number, width = sw) => paths.push({ d, ink, width: +width.toFixed(2), delay: +delay.toFixed(3) });

  if (variant === "mark") {
    for (let i = 0; i < 6; i++) {
      const ph = (TAU * i) / 6;
      add(trace((t) => 0.56 + 0.39 * Math.sin(5 * t + ph), -Math.PI / 2, n(500)), "ink", 0);
    }
    add(trace(() => 0.975, 0, n(300)), "ink", 0);
    return { variant, params: p, paths, hourglass: HOURGLASS };
  }

  if (variant === "stamp") {
    add(trace((t) => 0.975 + 0.012 * Math.sin(p.sc * t), p.rot, n(1600)), "ink", 0);
    add(trace(() => 0.915, 0, n(400)), "ink", 0.02, sw * 0.8);
    const lo = Math.max(5, Math.ceil(p.l1 / 2));
    const lobes = Math.round(p.n1 / 2);
    for (let i = 0; i < lo; i++) {
      const ph = (TAU * i) / lo;
      add(trace((t) => 0.72 + 0.13 * (0.62 + 0.38 * Math.cos(p.pe * t)) * Math.sin(lobes * t + ph), p.rot, n(900)), "ink", 0.04 + i * 0.02);
    }
    const flowerAt = paths.length;
    for (let i = 0; i < 6; i++) {
      const ph = (TAU * i) / 6;
      add(
        trace((t) => 0.42 * (0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.cos(p.k * t + ph), p.dk)), p.rot, n(900)),
        "ink",
        0.2 + i * 0.03,
      );
    }
    add(trace(() => 0.13, 0, n(200)), "ink", 0.4);
    // the border (2 lines), the lobes, then the core flower and its ring
    return { variant, params: p, paths, bands: [2, flowerAt] };
  }

  const R1 = 0.81;
  const R2 = 0.585;
  const Rc = 0.42;
  // border crimp: two fine lines
  for (const s of [-1, 1]) add(trace((t) => 0.978 + s * 0.011 * Math.sin(p.sc * t), p.rot, n(2400)), "ink", 0, sw * 0.9);
  // outer weave (brand ink), enveloped by cos(pe·t)
  for (let i = 0; i < p.l1; i++) {
    const ph = (TAU * i) / p.l1;
    add(trace((t) => R1 + p.a1 * (0.62 + 0.38 * Math.cos(p.pe * t)) * Math.sin(p.n1 * t + ph), p.rot, n(1400)), "ink", 0.02 + i * 0.012);
  }
  const innerAt = paths.length;
  // inner weave (guilloche ink), frequency-modulated
  for (let i = 0; i < p.l2; i++) {
    const ph = (TAU * i) / p.l2;
    add(
      trace((t) => R2 + p.a2 * (0.55 + 0.45 * Math.abs(Math.cos((p.n2 * t) / 2))) * Math.sin(p.m2 * t + ph + p.tw * Math.sin(p.n2 * t)), p.rot, n(1400)),
      "ink2",
      0.12 + i * 0.014,
      sw * 1.2,
    );
  }
  const coreAt = paths.length;
  // core: a woven flower of 6 + 2·cc lines
  const L3 = 6 + p.cc * 2;
  for (let i = 0; i < L3; i++) {
    const ph = (TAU * i) / L3;
    add(trace((t) => Rc * (0.4 + 0.6 * Math.pow(0.5 + 0.5 * Math.cos(p.k * t + ph), p.dk)), p.rot, n(1400)), "ink", 0.28 + i * 0.02);
  }
  add(trace(() => Rc * 0.33, 0, n(300)), "ink", 0.45, sw * 1.2);
  return { variant, params: p, paths, bands: [innerAt, coreAt] };
}

/**
 * A full rosette's line work as its three rings, outside in: the border and the outer weave, the inner weave, the core
 * (with its centre ring). The seal that builds as the case progresses (taste-9 ruling 2) darkens one ring per finished
 * step over the whole faint drawing, from a fixed, generic seed, never from anything the user gave.
 */
export function rosetteRings(d: RosetteDrawing): [RosettePath[], RosettePath[], RosettePath[]] {
  // the band boundaries come from the builder (R5 review M9: re-deriving them here could drift from the drawing)
  if (!d.bands) return [d.paths, [], []];
  const [a, b] = d.bands;
  return [d.paths.slice(0, a), d.paths.slice(a, b), d.paths.slice(b)];
}

/** The building seal's fixed seed: generic, the same for every case (never derived from user data). */
export const PREVIEW_SEED = "5ea15ea15ea15ea15ea15ea15ea15ea15ea15ea15ea15ea15ea15ea15ea15ea1";
