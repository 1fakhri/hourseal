// The red ballpoint pen (handoff "Pen mark"; ported from build/mockups/src/shared.js HS.pen). Pure geometry: a seeded
// hand-drawn stroke as a filled band (pressure varies its width), plus its centre line for the draw-in mask.

const TAU = Math.PI * 2;

/** A seeded 0…1 value: the same seed always draws the same mark, on every visit. */
export function rnd(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

type Pt = [x: number, y: number, u: number];

/** The band (a filled outline) and the centre line of a stroke through `pts` (u = 0…1 along the stroke). */
function inkBand(pts: Pt[], seed: number, weight = 1): { band: string; mid: string } {
  const N = pts.length - 1;
  let outer = "";
  let inner = "";
  let mid = "";
  for (let s = 0; s <= N; s++) {
    const a0 = pts[Math.max(0, s - 1)];
    const a1 = pts[Math.min(N, s + 1)];
    const P = pts[s];
    const dx = a1[0] - a0[0];
    const dy = a1[1] - a0[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    const u = P[2];
    // pressure ramps in over the first 6% and tapers to 12% over the last 14%
    const press = Math.min(1, u / 0.06) * (u > 0.86 ? Math.max(0.12, 1 - (u - 0.86) / 0.14) : 1);
    const w = weight * (0.35 + 1.05 * press) * (0.82 + 0.18 * Math.sin(17 * u + seed * 3) + 0.1 * Math.sin(41 * u + seed));
    outer += (s ? "L" : "M") + (P[0] + nx * w).toFixed(2) + " " + (P[1] + ny * w).toFixed(2);
    inner = "L" + (P[0] - nx * w).toFixed(2) + " " + (P[1] - ny * w).toFixed(2) + inner;
    mid += (s ? "L" : "M") + P[0].toFixed(2) + " " + P[1].toFixed(2);
  }
  return { band: outer + inner + "Z", mid };
}

export type PenRingShape = {
  /** svg box, placed at (left, top) relative to the ringed span */
  width: number;
  height: number;
  left: number;
  top: number;
  band: string;
  mid: string;
};

/**
 * A ring round a word of width W and height H (px) set at `fontSize`: a seeded wobbly superellipse (exponent 2.6) that
 * runs 1.32–1.40 turns, so the second pass overshoots the start and lifts off at an open end. The vertical radius is
 * solved so the cap height + 2 px stays inside the ring at the word's ends.
 */
export function penRing(W: number, H: number, fontSize: number, seed: number, padX?: number): PenRingShape {
  const fs = fontSize;
  const pad = padX ?? Math.max(7, fs * 0.45);
  const rx = W / 2 + pad;
  const P = 2.6;
  const g = fs * 0.37 + 2;
  const q = Math.pow(1 - Math.pow(W / 2 / rx, P), 1 / P);
  const ry = Math.max(fs * 0.6, g / q);
  const m = 10;
  const VW = 2 * rx + 2 * m;
  const VH = 2 * ry + 2 * m;
  const cx = VW / 2 + (rnd(seed + 1) - 0.5) * 2;
  const cy = VH / 2 + (rnd(seed + 2) - 0.5) * 1.5;
  const p1 = rnd(seed + 3) * TAU;
  const p2 = rnd(seed + 4) * TAU;
  const p3 = rnd(seed + 5) * TAU;
  const N = 220;
  const start = -2.35 + (rnd(seed + 6) - 0.5) * 0.4;
  const turns = 1.32 + rnd(seed + 7) * 0.08;
  const tilt = ((rnd(seed + 8) - 0.5) * 7 * Math.PI) / 180;
  const pts: Pt[] = [];
  for (let s = 0; s <= N; s++) {
    const u = s / N;
    const t = start + u * turns * TAU;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    const k = Math.pow(Math.pow(Math.abs(c), P) + Math.pow(Math.abs(sn), P), -1 / P);
    const wob = 1 + 0.035 * Math.sin(t + p1) + 0.022 * Math.sin(2 * t + p2) + 0.014 * Math.sin(3 * t + p3);
    const drift = 0.975 + 0.05 * u;
    const lift = u > 0.9 ? 0.07 * Math.pow((u - 0.9) / 0.1, 2) : 0;
    const egg = c > 0 ? 1.015 : 0.99;
    const x = rx * k * c * egg * (wob * drift + lift);
    const y = ry * k * sn * (wob * drift + lift * 1.6);
    pts.push([cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt), u]);
  }
  return { width: VW, height: VH, left: W / 2 - VW / 2, top: H / 2 - VH / 2, ...inkBand(pts, seed) };
}

export type XY = { x: number; y: number };

/**
 * A pen line through `knots` (container px), drawn by hand: a Catmull-Rom curve through every knot (the ends clamped),
 * a slight seeded wobble across the line that fades out at both ends (they meet the rings), and the same pressure as
 * the ring.
 */
export function penLine(knots: XY[], seed: number): { band: string; mid: string } {
  const k = knots.length < 2 ? [knots[0] ?? { x: 0, y: 0 }, knots[0] ?? { x: 0, y: 0 }] : knots;
  const segs = k.length - 1;
  const at = (u: number): XY => {
    const f = Math.min(segs - 1e-9, Math.max(0, u * segs));
    const i = Math.floor(f);
    const t = f - i;
    const p0 = k[Math.max(0, i - 1)];
    const p1 = k[i];
    const p2 = k[i + 1];
    const p3 = k[Math.min(segs, i + 2)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    const s = 1 - t;
    return {
      x: s * s * s * p1.x + 3 * s * s * t * c1.x + 3 * s * t * t * c2.x + t * t * t * p2.x,
      y: s * s * s * p1.y + 3 * s * s * t * c1.y + 3 * s * t * t * c2.y + t * t * t * p2.y,
    };
  };
  const N = 60 * segs;
  const ph = rnd(seed + 11) * TAU;
  const pts: Pt[] = [];
  for (let s = 0; s <= N; s++) {
    const u = s / N;
    const p = at(u);
    const q = at(Math.min(1, u + 1 / N));
    const r = at(Math.max(0, u - 1 / N));
    const dx = q.x - r.x;
    const dy = q.y - r.y;
    const l = Math.hypot(dx, dy) || 1;
    const wob = Math.sin(Math.PI * u) * (0.9 * Math.sin(u * 9 + ph) + 0.4 * Math.sin(u * 23 + ph * 2));
    pts.push([p.x + (-dy / l) * wob, p.y + (dx / l) * wob, u]);
  }
  return inkBand(pts, seed, 0.9);
}
