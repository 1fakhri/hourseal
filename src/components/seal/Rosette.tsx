"use client";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { rosette, type RosetteVariant } from "@/lib/seal/rosette";
import { cn } from "@/ui/cn";

/**
 * The guilloche rosette drawn from a SHA-256 (lib/seal/rosette): the Sealed page's seal (`full`), the small stamp on a
 * document preview (`stamp`, under 120 px) and the logo (`mark`). Decorative: the hash text always sits beside it.
 * `animate` (the Sealed page only): the lines draw in once, about 1.2 s with a stagger, when any of it comes into view;
 * static under reduced motion (globals.css).
 */
/** The crack a broken seal splits along: top to bottom, jagged, a little off centre (viewBox units). */
const CRACK = "40 -520 L18 -380 L62 -250 L-8 -120 L36 10 L-30 150 L22 290 L-12 400 L14 520";

export function Rosette({
  hash,
  variant = "full",
  size,
  ink = "#0F5C5A",
  ink2 = "#8FB3AA",
  animate = false,
  broken = false,
  className,
  style,
}: {
  hash: string;
  variant?: RosetteVariant;
  /** rendered width in px (sets the stroke and how finely the curves are traced) */
  size: number;
  ink?: string;
  ink2?: string;
  animate?: boolean;
  /** the verify page when a file differs: the seal drawn broken, a jagged crack through it and the halves apart */
  broken?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const drawing = useMemo(() => rosette(hash, { variant, size }), [hash, variant, size]);
  const maskId = `hs-mask${useId().replace(/[^\w-]/g, "")}`;
  const ref = useRef<SVGSVGElement>(null);
  const [draw, setDraw] = useState<"wait" | "go" | null>(animate ? "wait" : null);

  useEffect(() => {
    if (!animate || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") {
      const id = window.requestAnimationFrame(() => setDraw("go"));
      return () => window.cancelAnimationFrame(id);
    }
    // as soon as any of it is on screen (R3 review, I3): a seal half under the fold still draws on load
    const io = new IntersectionObserver(
      (es) => {
        if (es[0].isIntersecting) {
          setDraw("go");
          io.disconnect();
        }
      },
      { threshold: 0 },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [animate]);
  // once drawn, the lines are static: a seal hidden and shown again (a resize across 1080) doesn't replay the draw
  useEffect(() => {
    if (draw !== "go") return;
    const last = Math.max(0, ...drawing.paths.map((p) => p.delay));
    const id = window.setTimeout(() => setDraw(null), (last + 1.2) * 1000);
    return () => window.clearTimeout(id);
  }, [draw, drawing]);

  return (
    <svg
      ref={ref}
      viewBox="-500 -500 1000 1000"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-draw={draw ?? undefined}
      className={cn("ros", className)}
      style={style}
    >
      {drawing.hourglass && (
        <mask id={maskId} maskUnits="userSpaceOnUse" x={-500} y={-500} width={1000} height={1000}>
          <rect x={-500} y={-500} width={1000} height={1000} fill="#fff" />
          <path d={drawing.hourglass} fill="#000" />
        </mask>
      )}
      {broken && (
        <defs>
          <clipPath id={`${maskId}-a`} clipPathUnits="userSpaceOnUse">
            <path d={`M${CRACK} L-520 520 L-520 -520 Z`} />
          </clipPath>
          <clipPath id={`${maskId}-b`} clipPathUnits="userSpaceOnUse">
            <path d={`M${CRACK} L520 520 L520 -520 Z`} />
          </clipPath>
        </defs>
      )}
      {(broken ? (["a", "b"] as const) : ([null] as const)).map((half) => (
        <g
          key={half ?? "whole"}
          mask={drawing.hourglass ? `url(#${maskId})` : undefined}
          clipPath={half ? `url(#${maskId}-${half})` : undefined}
          transform={half === "a" ? "scale(0.94) translate(-16 -5) rotate(-2.5)" : half === "b" ? "scale(0.94) translate(16 5) rotate(2.5)" : undefined}
        >
          {drawing.paths.map((p, i) => (
            <path
              key={i}
              d={p.d}
              fill="none"
              stroke={p.ink === "ink" ? ink : ink2}
              strokeWidth={p.width}
              strokeLinecap="round"
              pathLength={animate ? 1 : undefined}
              style={animate ? ({ "--d": `${p.delay}s` } as CSSProperties) : undefined}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
