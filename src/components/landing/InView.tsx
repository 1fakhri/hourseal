"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/ui/cn";

/**
 * A product shot that fades in once as it enters the viewport (design-direction-v3 §7: no scroll-jacking, no
 * parallax). 300 ms, opacity and 8 px up; under reduced motion it is simply there. The server HTML shows it, so the
 * page reads without JavaScript; only a shot still below the fold when the page hydrates waits for its entrance.
 */
export function InView({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"shown" | "waiting" | "entered">("shown");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return; // already on screen: no flash
    setState("waiting");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("entered");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={cn("inview", className)} data-inview={state}>
      {children}
    </div>
  );
}
