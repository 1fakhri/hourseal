"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { penLine, penRing, type PenRingShape, type XY } from "./pen";

const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The red pen ring round a mismatched value, drawn once (handoff "Pen mark"). An absolutely placed SVG overlay, so it
 * never changes the line box; the span's side margins (`--rm`, 9 px; 0 at a line start) keep neighbouring words
 * clear. `seed` fixes the hand (the same mark on every visit); `delay` staggers it after other marks. Static under
 * reduced motion. `id` lets a PenLink find it.
 */
export function PenRing({
  children,
  seed,
  delay = 0.4,
  padX,
  margin,
  id,
  className,
  still = false,
}: {
  children: ReactNode;
  seed: number;
  delay?: number;
  /** drawn already, no draw-in (the rail's rings after their first showing in a session) */
  still?: boolean;
  /** horizontal pad round the word (default max(7, 0.45 × font size); 5 for an amount inside a sentence) */
  padX?: number;
  /** side margin of the ringed span (px): 9 by default, 0 at a line start */
  margin?: number;
  id?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shape, setShape] = useState<PenRingShape | null>(null);
  const [drawn, setDrawn] = useState(still);

  useIsoLayout(() => {
    const el = ref.current;
    if (!el) return;
    let last = "";
    const measure = () => {
      const W = el.offsetWidth;
      const H = el.offsetHeight;
      if (!W || `${W}x${H}` === last) return;
      last = `${W}x${H}`;
      setShape(penRing(W, H, parseFloat(getComputedStyle(el).fontSize), seed, padX));
    };
    measure();
    // the face may still be loading: measure again once it has (the word's width changes)
    document.fonts?.ready.then(measure);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [seed, padX]);

  return (
    <span ref={ref} id={id} data-pen-ring="" className={className ? `pen-ring ${className}` : "pen-ring"} style={margin !== undefined ? ({ "--rm": `${margin}px` } as CSSProperties) : undefined}>
      {children}
      {shape && (
        <svg
          className="pen"
          width={shape.width}
          height={shape.height}
          viewBox={`0 0 ${shape.width} ${shape.height}`}
          aria-hidden="true"
          focusable="false"
          style={{ left: shape.left, top: shape.top }}
        >
          <Ink band={shape.band} mid={shape.mid} delay={delay} drawn={drawn} onDrawn={() => setDrawn(true)} w={shape.width} h={shape.height} />
        </svg>
      )}
    </span>
  );
}

/** The ink band, drawn in once through a mask that follows the centre line (removed when the stroke is done). */
function Ink({ band, mid, delay, drawn, onDrawn, w, h }: { band: string; mid: string; delay: number; drawn: boolean; onDrawn: () => void; w: number; h: number }) {
  const maskId = `pm${useId().replace(/[^\w-]/g, "")}`;
  return (
    <>
      {!drawn && (
        <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
          <path
            className="pen-draw"
            d={mid}
            fill="none"
            stroke="#fff"
            strokeWidth={8}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            style={{ animationDelay: `${delay}s` }}
            onAnimationEnd={onDrawn}
          />
        </mask>
      )}
      <path d={band} style={{ fill: "var(--red)" }} fillOpacity={0.92} mask={drawn ? undefined : `url(#${maskId})`} />
    </>
  );
}

/** A rect relative to the PenLink's container, or null when the element is missing or not shown. */
export type RectOf = (id: string) => { left: number; right: number; top: number; bottom: number; width: number; height: number; cx: number; cy: number } | null;

/**
 * One red pen line joining two rings (taste-6 ruling 5: the landing's catch as one composed object). Rendered inside a
 * `position: relative` container; `route` gets the rects of elements by id (relative to the container; a ring's rect
 * is its ink's svg box) and returns the knots the line passes through, or null (nothing to draw at this width). Drawn
 * once, after the rings; static under reduced motion.
 */
export function PenLink({ route, seed, delay = 1.2 }: { route: (rect: RectOf) => XY[] | null; seed: number; delay?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const routeRef = useRef(route);
  useIsoLayout(() => {
    routeRef.current = route;
  });
  const [geo, setGeo] = useState<{ w: number; h: number; band: string; mid: string } | null>(null);
  const [drawn, setDrawn] = useState(false);

  useIsoLayout(() => {
    const svg = ref.current;
    const box = svg?.parentElement;
    if (!svg || !box) return;
    const measure = () => {
      const c = box.getBoundingClientRect();
      const rect: RectOf = (id) => {
        const el = document.getElementById(id);
        const target = el?.hasAttribute("data-pen-ring") ? (el.querySelector("svg.pen") ?? el) : el;
        if (!target) return null;
        const r = target.getBoundingClientRect();
        if (!r.width) return null;
        const left = r.left - c.left;
        const top = r.top - c.top;
        return { left, top, right: left + r.width, bottom: top + r.height, width: r.width, height: r.height, cx: left + r.width / 2, cy: top + r.height / 2 };
      };
      const knots = c.width ? routeRef.current(rect) : null;
      setGeo(knots ? { w: c.width, h: c.height, ...penLine(knots, seed) } : null);
    };
    measure();
    const t = window.setTimeout(measure, 150); // after the rings have measured themselves
    document.fonts?.ready.then(() => window.setTimeout(measure, 50));
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => window.requestAnimationFrame(measure));
    ro?.observe(box);
    return () => {
      window.clearTimeout(t);
      ro?.disconnect();
    };
  }, [seed]);

  return (
    <svg
      ref={ref}
      className="pen pen-link"
      aria-hidden="true"
      focusable="false"
      width={geo?.w ?? 0}
      height={geo?.h ?? 0}
      viewBox={`0 0 ${geo?.w ?? 1} ${geo?.h ?? 1}`}
      style={{ left: 0, top: 0 }}
    >
      {geo && <Ink band={geo.band} mid={geo.mid} delay={delay} drawn={drawn} onDrawn={() => setDrawn(true)} w={geo.w} h={geo.h} />}
    </svg>
  );
}
