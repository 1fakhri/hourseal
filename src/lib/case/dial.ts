// The golden-hour geometry of v3 (design-direction-v3 §11), ported from build/mockups-v3/src/parts.py: the case home's
// dial (60 minute marks, the spent ones pale; `dial_svg`) and the top bar's pie (the time left as a wedge from 12
// o'clock; `pie`). Pure numbers: the components draw them.

export type DialTick = { x1: number; y1: number; x2: number; y2: number; major: boolean; spent: boolean; width: number };

/** Two decimals, as the mockup writes them (and no "-0"). */
const r2 = (v: number) => Math.round(v * 100) / 100 || 0;

/**
 * The 60 marks of the dial in a -100..100 box. `minutesLeft` (whole minutes, 0..60): the first 60 - left marks from
 * 12 o'clock are spent. `big`: the 220 px dial (long majors, thin marks); else the small one (short, heavy marks).
 */
export function dialTicks(minutesLeft: number, big: boolean): DialTick[] {
  const spent = 60 - Math.max(0, Math.min(60, minutesLeft));
  return Array.from({ length: 60 }, (_, m) => {
    const a = -Math.PI / 2 + (m * 2 * Math.PI) / 60;
    const major = m % 15 === 0;
    const r1 = 96;
    const r0 = big ? (major ? 80 : 86) : major ? 74 : 80;
    const width = big ? (major ? 3.2 : 2.2) : 7;
    return {
      x1: r2(r0 * Math.cos(a)),
      y1: r2(r0 * Math.sin(a)),
      x2: r2(r1 * Math.cos(a)),
      y2: r2(r1 * Math.sin(a)),
      major,
      spent: m < spent,
      width,
    };
  });
}

/**
 * The pie's wedge in a -12..12 box (radius 9, inside an r 11 hairline circle): the share of the hour still left,
 * clockwise from 12 o'clock. "" when none is left (after the hour the pie is an empty circle).
 */
/** Whole minutes left for the dial and the pie ("46:12" left reads as 47, as the mockup draws it). */
export function minutesLeftOf(msLeft: number): number {
  return Math.max(0, Math.min(60, Math.ceil(msLeft / 60_000)));
}

export function piePath(minutesLeft: number): string {
  const f = Math.max(0, Math.min(60, minutesLeft)) / 60;
  if (f <= 0) return "";
  // a whole hour: the arc's two ends would meet and draw nothing, so two half arcs
  if (f >= 1) return "M0 0V-9A9 9 0 1 1 0 9A9 9 0 1 1 0 -9Z";
  const a = -Math.PI / 2 + f * 2 * Math.PI;
  const large = f > 0.5 ? 1 : 0;
  const x = 9 * Math.cos(a);
  const y = 9 * Math.sin(a);
  return `M0 0V-9A9 9 0 ${large} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`;
}
