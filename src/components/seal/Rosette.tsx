"use client";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { rosette, type RosetteVariant } from "@/lib/seal/rosette";
import { cn } from "@/ui/cn";

/**
 * The guilloche rosette drawn from a SHA-256 (lib/seal/rosette): the Sealed page's seal (`full`), the small stamp on a
 * document preview (`stamp`, under 120 px) and the logo (`mark`). Decorative: the hash text always sits beside it.
 * `animate` (the Sealed page only): the lines draw in once, about 1.2 s with a stagger, when 35% of it is in view;
 * static under reduced motion (globals.css).
 */
export function Rosette({
  hash,
  variant = "full",
  size,
  ink = "#0F5C5A",
  ink2 = "#8FB3AA",
  animate = false,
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
    const io = new IntersectionObserver(
      (es) => {
        if (es[0].intersectionRatio > 0.35) {
          setDraw("go");
          io.disconnect();
        }
      },
      { threshold: [0.35] },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [animate]);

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
      <g mask={drawing.hourglass ? `url(#${maskId})` : undefined}>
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
    </svg>
  );
}
