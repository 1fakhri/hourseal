"use client";
import { useEffect, useRef, useState } from "react";

const TAU = Math.PI * 2;
const TICKS = [60, 45, 30, 15, 0] as const;

/**
 * The golden-hour band as a bar (taste-7 ruling 9): the hour runs left to right. The part already gone is a solid ink
 * bar; the part still left (from the bar's end to 0) is the guilloche line, three fine strands in --band ink. In the last
 * 15 minutes both turn red. The hero (30 px tall, the case home) keeps the 60 min / 45 / 30 / 15 / 0 scale under it; the
 * header's band is the bar alone (the numerals beside it carry the time). Under 260 px: the same bar, the line plain.
 * Decorative: the numerals beside it carry the time. `fraction`: the share of the hour still left, 1 → 0.
 */
export function ClockBand({ fraction, className }: { fraction: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((b) => {
        const w = Math.max(60, Math.round(r.width));
        const h = Math.max(6, Math.round(r.height));
        return b && b.w === w && b.h === h ? b : { w, h };
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const f = Math.min(1, Math.max(0, fraction));
  const red = f <= 0.25;
  return (
    <div ref={ref} className={className ? `gauge ${className}` : "gauge"} aria-hidden="true" data-band={red ? "red" : "ok"}>
      {box && <Band W={box.w} H={box.h} f={f} red={red} />}
    </div>
  );
}

function Band({ W, H, f, red }: { W: number; H: number; f: number; red: boolean }) {
  const narrow = W < 260;
  const scale = H >= 26 && !narrow;
  const x0 = 1;
  const x1 = W - 1;
  const cut = x0 + (x1 - x0) * (1 - f);
  const inkC = red ? "#C4321F" : "#14232A";
  const bandC = red ? "#D9806F" : "#5F8C82";
  const lab = scale ? 15 : 0;
  const BH = H - lab;
  const mid = scale ? 6 : BH / 2;
  const bar = narrow ? 4 : 6;
  const lines: string[] = [];
  if (narrow) lines.push(`M${cut.toFixed(1)} ${mid}L${x1} ${mid}`);
  else {
    const L = 3;
    const A = 2.1;
    const lam = 64;
    for (let i = 0; i < L; i++) {
      let d = "";
      for (let x = cut; x <= x1 + 0.1; x += 1.5) {
        const y = mid + A * Math.sin((TAU * x) / lam + (i * TAU) / L) + 0.6 * Math.sin((TAU * x) / (lam / 3.2) - i);
        d += (d ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(2);
      }
      if (d) lines.push(d);
    }
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`}>
      {lines.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={bandC} strokeWidth={narrow ? 1.5 : 1} />
      ))}
      {cut > x0 + 0.5 && <rect x={x0} y={mid - bar / 2} width={cut - x0} height={bar} rx={bar / 2} fill={inkC} />}
      <line x1={x1} x2={x1} y1={mid - bar} y2={mid + bar} stroke="#5D6F74" strokeWidth={1} />
      {scale &&
        TICKS.map((m, k) => {
          const x = x0 + ((x1 - x0) * k) / 4;
          return (
            <text key={m} x={x} y={H - 1} fontSize={13} style={{ fontFamily: "var(--sans)" }} fill="#3A4B51" textAnchor={k === 0 ? "start" : k === 4 ? "end" : "middle"}>
              {m === 60 && W > 220 ? "60 min" : String(m)}
            </text>
          );
        })}
    </svg>
  );
}
