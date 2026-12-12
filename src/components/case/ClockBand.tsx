"use client";
import { useEffect, useRef, useState } from "react";

const TAU = Math.PI * 2;
const TICKS = [60, 45, 30, 15, 0] as const;

/**
 * The golden-hour gauge (handoff "Band"): a scale of the hour, labelled 60 min, 45, 30, 15, 0 (minutes left). The time
 * that is left (from now to 0, next to the numerals) is 7 fine guilloche lines in --band ink, tapering out of the
 * hairline of the time already gone. Under 260 px of width it can't be read: a plain 3 px bar, the remaining part in
 * brand ink at the right. In the last 15 minutes it turns red. Decorative: the numerals beside it carry the time.
 * `fraction`: the share of the hour still left, 1 → 0.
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
  const x0 = 1;
  const x1 = W - 1;
  const cut = x0 + (x1 - x0) * (1 - f);
  const inkC = red ? "#C4321F" : "#0F5C5A";
  if (narrow) {
    const mid = H / 2;
    return (
      <svg viewBox={`0 0 ${W} ${H}`}>
        <rect x={x0} y={mid - 1.5} width={x1 - x0} height={3} rx={1.5} fill="#C9D6D1" />
        <rect x={cut} y={mid - 1.5} width={Math.max(0, x1 - cut)} height={3} rx={1.5} fill={inkC} />
      </svg>
    );
  }
  const lab = 14;
  const BH = H - lab - 3;
  const mid = BH / 2;
  const L = 7;
  const lam = Math.max(70, BH * 5);
  const sp = BH * 0.07;
  const A = BH * 0.2;
  const A2 = BH * 0.05;
  const bandC = red ? "#D9806F" : "#7FA69D";
  const taper = Math.min(40, W * 0.1);
  const lines: string[] = [];
  for (let i = 0; i < L; i++) {
    let d = "";
    for (let x = cut; x <= x1 + 0.1; x += 1.5) {
      const u = Math.min(1, (x - cut) / taper);
      const e = u * u * (3 - 2 * u);
      const y = mid + e * ((i - (L - 1) / 2) * sp + A * Math.sin((TAU * x) / lam + i * 0.3) + A2 * Math.sin((TAU * x) / (lam / 3) - i * 0.5));
      d += (d ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(2);
    }
    if (d) lines.push(d);
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`}>
      <line x1={x0} x2={cut} y1={mid} y2={mid} stroke="#9DB0AA" strokeWidth={1} />
      {lines.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={bandC} strokeWidth={0.8} />
      ))}
      {TICKS.map((m, k) => {
        const x = x0 + ((x1 - x0) * k) / 4;
        return (
          <g key={m}>
            <line x1={x} x2={x} y1={BH - 3} y2={BH + 2} stroke="#5D6F74" strokeWidth={1} />
            <text x={x} y={H - 1} fontSize={13} style={{ fontFamily: "var(--sans)" }} fill="#3A4B51" textAnchor={k === 0 ? "start" : k === 4 ? "end" : "middle"}>
              {m === 60 && W > 220 ? "60 min" : String(m)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
