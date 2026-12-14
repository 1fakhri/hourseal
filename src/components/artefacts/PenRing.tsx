import type { ReactNode } from "react";

/**
 * The pen's hand-drawn ring around a few words (build/mockups-v3/src/parts.py `ring()`, verbatim): two passes with an
 * open end, red, a non-scaling stroke so it keeps its weight on any width. Decorative: the words it rings carry the
 * meaning. Static here; Task 5 adds the draw.
 */
export function PenRing({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span className="ringed" id={id}>
      {children}
      <svg className="pen-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path vectorEffect="non-scaling-stroke" strokeWidth={2.2} d="M10 21C6 9 36 2.5 66 4c25 1.3 33 10 29 21-4.6 11.6-41 14.5-68 11C9 33.5 2.5 25 9 15.5 15 7.5 33 5 50 5.5" />
        <path vectorEffect="non-scaling-stroke" strokeWidth={1.21} opacity={0.7} d="M14 30c-8-7-6-17 12-22 20-5.5 52-4 64 3" />
      </svg>
    </span>
  );
}
