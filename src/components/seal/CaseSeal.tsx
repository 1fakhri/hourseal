"use client";
import { useId, type ReactNode } from "react";
import { SEAL_CIRCLE, SEAL_INK, sealShape, type SealMode } from "@/lib/seal/shape";
import { cn } from "@/ui/cn";

/** The two halves of a broken seal: each side of the crack, and where it ends up (parts.py `sealring`, mode broken). */
const HALVES = [
  { side: "l", from: "M-60 -60 H-8", to: "V60 H-60Z", transform: "translate(-3.2 1.2) rotate(-4)" },
  { side: "r", from: "M60 -60 H-8", to: "V60 H60Z", transform: "translate(3.2 -1) rotate(3)" },
] as const;

/**
 * The case seal (design-direction-v3 §1): a pressed wax seal whose 64 edge bumps and 64 white marks are the 64
 * characters of the evidence's SHA-256, a thin ring, and the hourglass at its centre (lib/seal/shape `sealShape`).
 * `mode`: ink while unsealed or waiting, petrol (`holds`) once it holds, red and split along its crack (`broken`).
 * `upto`: how many marks are pressed so far (sealing). `label` makes it an image with that name; without one it is
 * decoration (its meaning is always in the words beside it).
 *
 * Motion (direction §7, seal.css; none under reduced motion, where the end state shows at once):
 * - `press`: the marks turn on in hash order as `upto` rises, and the edge goes from the circle to the pressed
 *   outline in the last 200 ms;
 * - `hold`: ink to petrol over 300 ms;
 * - `split`: the halves move apart (±3.2 px, −4° and +3°) over 400 ms, ease-out.
 */
export function CaseSeal({
  hash,
  mode = "ink",
  size,
  upto = 64,
  label,
  animate,
  className,
}: {
  hash: string;
  mode?: SealMode;
  size: number;
  upto?: number;
  label?: string;
  animate?: "press" | "hold" | "split";
  className?: string;
}) {
  const s = sealShape(hash, { upto });
  const id = `seal${useId().replace(/[^\w-]/g, "")}`;
  const fill = SEAL_INK[mode];
  const whole = upto >= 64;
  const body: ReactNode = (
    <>
      {/* pressing: the plain circle gives way to the pressed outline as the last mark goes on */}
      {animate === "press" && whole && <path className="seal-circle" d={SEAL_CIRCLE} fill={fill} />}
      <path className="seal-edge" d={s.edge} fill={fill} />
      <circle r={s.ring.r} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={0.7} />
      <g strokeWidth={1.1} strokeLinecap="round" stroke="#fff">
        {s.ticks.map((t, i) => (
          <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} opacity={t.on ? 1 : 0.18} />
        ))}
      </g>
      <path d={s.hourglass.d} transform={`scale(${s.hourglass.scale})`} fill="#fff" />
    </>
  );
  const rest = s.crack.replace(/^M\S+ \S+ /, "");
  return (
    <svg
      viewBox="-52 -52 104 104"
      width={size}
      height={size}
      focusable="false"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-mode={mode}
      data-animate={animate}
      className={cn("case-seal", className)}
    >
      {mode === "broken" ? (
        <>
          <defs>
            {HALVES.map((h) => (
              <clipPath key={h.side} id={`${id}-${h.side}`}>
                <path d={`${h.from} ${rest} ${h.to}`} />
              </clipPath>
            ))}
          </defs>
          {HALVES.map((h) => (
            <g key={h.side} clipPath={`url(#${id}-${h.side})`} transform={h.transform} className={`seal-half seal-${h.side}`}>
              {body}
            </g>
          ))}
        </>
      ) : (
        body
      )}
    </svg>
  );
}
