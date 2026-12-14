"use client";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/ui/cn";

const useIsoLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

// build/mockups-v3/src/parts.py ring(), verbatim: two passes with an open end
const PASSES = [
  { d: "M10 21C6 9 36 2.5 66 4c25 1.3 33 10 29 21-4.6 11.6-41 14.5-68 11C9 33.5 2.5 25 9 15.5 15 7.5 33 5 50 5.5", w: 2.2 },
  { d: "M14 30c-8-7-6-17 12-22 20-5.5 52-4 64 3", w: 1.21, opacity: 0.7 },
] as const;

/** A path's length as drawn on screen: the ring is stretched (preserveAspectRatio none) and its stroke does not scale,
 *  so its dashes are in screen pixels, not in the path's own units. */
function screenLength(path: SVGPathElement): number {
  try {
    const m = path.getScreenCTM?.();
    if (!m || !path.getTotalLength) return 0;
    const total = path.getTotalLength();
    if (!(total > 0)) return 0;
    let len = 0;
    let last: DOMPoint | null = null;
    for (let i = 0; i <= 64; i++) {
      const p = path.getPointAtLength((total * i) / 64).matrixTransform(m);
      if (last) len += Math.hypot(p.x - last.x, p.y - last.y);
      last = p;
    }
    return Number.isFinite(len) ? Math.ceil(len) : 0;
  } catch {
    // not laid out (a hidden screen), or no SVG geometry at all: no length
    return 0;
  }
}

/** The next frame, or a timer where there are no frames. */
const nextFrame = (fn: () => void): (() => void) => {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(fn);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(fn, 16);
  return () => clearTimeout(id);
};
/** Once the fonts are in (at once where the page has no font set). */
const fontsReady = (): Promise<unknown> => (typeof document !== "undefined" && document.fonts?.ready) || Promise.resolve();

/**
 * The pen's hand-drawn ring around a few words (build/mockups-v3/src/parts.py `ring()`, verbatim): two passes with an
 * open end, red, a non-scaling stroke so it keeps its weight on any width. Decorative: the words it rings carry the
 * meaning. `draw`: drawn once, pass by pass (stroke-dashoffset; check.css sets when), never looping; under reduced
 * motion it shows at once. `id` lets a PenConnector find it.
 */
export function PenRing({ children, id, draw = false, className }: { children: ReactNode; id?: string; draw?: boolean; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  // the passes' screen lengths, once measured (the draw waits for them: a dash needs the real length)
  const [lens, setLens] = useState<number[] | null>(null);
  const [done, setDone] = useState(false);

  useIsoLayout(() => {
    if (!draw || done) return;
    const el = svg.current;
    if (!el) return;
    let live = true;
    let cancel = () => {};
    let ok = false;
    const measure = () => {
      const ls = [...el.querySelectorAll("path")].map(screenLength);
      if (ls.length && ls.every((l) => l > 0)) {
        ok = true;
        setLens(ls);
      }
    };
    measure();
    // the face may still be loading (the word, and so the ring, is then a little wider): measured again once it is in
    // and laid out. Never measured at all: the ring shows drawn in full, with no animation; it never stays hidden
    const settle = () => {
      if (!live) return;
      cancel = nextFrame(() => {
        if (!live) return;
        measure();
        if (!ok) setDone(true);
      });
    };
    fontsReady().then(settle, settle);
    return () => {
      live = false;
      cancel();
    };
  }, [draw, done]);

  const drawing = draw && !done;
  return (
    <span className={cn("ringed", drawing && "draw", drawing && !lens && "pen-wait", className)} id={id}>
      {children}
      <svg ref={svg} className="pen-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {PASSES.map((p, i) => (
          <path
            key={i}
            vectorEffect="non-scaling-stroke"
            strokeWidth={p.w}
            opacity={"opacity" in p ? p.opacity : undefined}
            d={p.d}
            style={drawing && lens ? ({ "--len": `${lens[i]}px` } as CSSProperties) : undefined}
            // the last pass done: the dash goes, so a later resize can never cut the ring short
            onAnimationEnd={i === PASSES.length - 1 ? () => setDone(true) : undefined}
          />
        ))}
      </svg>
    </span>
  );
}

type Rect = { left: number; right: number; top: number; height: number };

/**
 * The pen's line from one ringed value to the other (check-mismatch.html `CONNECT_JS`): one cubic from the right of `a`
 * to the left of `b`, at the height of `c` (default `b`), bending through the gutter between the parent's first two
 * columns. Drawn inside its parent (position: relative), re-measured when the parent resizes and once the fonts are in.
 * Renders nothing while either element is missing. Ids are looked up inside the parent, never elsewhere in the page.
 * `draw`: drawn once after the rings (check.css sets when).
 */
export function PenConnector({ a, b, c, draw = false }: { a: string; b: string; c?: string; draw?: boolean }) {
  const mark = useRef<HTMLSpanElement>(null);
  const [d, setD] = useState<string | null>(null);

  useIsoLayout(() => {
    const box = mark.current?.parentElement;
    if (!box) return;
    const find = (id: string) => box.querySelector<HTMLElement>(`[id="${id}"]`);
    const measure = () => {
      const ea = find(a);
      const eb = find(b);
      const ec = (c && find(c)) || eb;
      const k0 = box.children[0];
      const k1 = box.children[1];
      if (!ea || !eb || !ec || !k0 || !k1) return setD(null);
      const rel = (el: Element): Rect => {
        const r = el.getBoundingClientRect();
        const o = box.getBoundingClientRect();
        return { left: r.left - o.left, right: r.right - o.left, top: r.top - o.top, height: r.height };
      };
      const ra = rel(ea);
      const rb = rel(eb);
      const rc = rel(ec);
      const gx = (rel(k0).right + rel(k1).left) / 2;
      const x1 = ra.right + 2;
      const y1 = ra.top + ra.height * 0.5;
      const x2 = rb.left - 5;
      const y2 = rc.top + rc.height * 0.5;
      const f = (n: number) => Math.round(n * 10) / 10;
      setD(`M${f(x1)} ${f(y1)} C ${f(gx + 6)} ${f(y1 + 4)}, ${f(gx - 10)} ${f(y2 - 6)}, ${f(x2)} ${f(y2)}`);
    };
    let live = true;
    const pending = new Set<() => void>();
    // a frame after a resize, cancelled with the line (and so never measuring an unmounted parent)
    const later = () => {
      const cancel = nextFrame(() => {
        pending.delete(cancel);
        if (live) measure();
      });
      pending.add(cancel);
    };
    measure();
    fontsReady().then(
      () => live && measure(),
      () => {},
    );
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    ro?.observe(box);
    return () => {
      live = false;
      pending.forEach((cancel) => cancel());
      pending.clear();
      ro?.disconnect();
    };
  }, [a, b, c]);

  return (
    <>
      {/* the parent's columns stay its first children: this marker (never shown) and the line come after them */}
      <span ref={mark} hidden />
      {d && (
        <svg className={cn("connector", draw && "draw")} aria-hidden="true" focusable="false">
          <path d={d} pathLength={1} />
        </svg>
      )}
    </>
  );
}
