"use client";
// Small client-side facts shared by screens: hydration, touch, and the phone's sticky action bar.
import { useEffect, useSyncExternalStore } from "react";

const noop = () => () => {};

/** false while the server HTML is on screen, true once React has hydrated. */
export const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

/** A phone or tablet: there is nothing to drop from, so a drop zone says "Choose". */
export const useTouch = () =>
  useSyncExternalStore(
    noop,
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );

/** A media query's answer, kept current (false on the server, or where the browser has no matchMedia). */
function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (on) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const m = window.matchMedia(query);
      m.addEventListener("change", on);
      return () => m.removeEventListener("change", on);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    () => false,
  );
}

/** The user asked for reduced motion: show the end state at once (design-direction-v3 §7). */
export const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");

/** The case file's pane is on screen (from 1181 px, design-direction-v3 §4); below it the screen draws its own. */
export const usePaneShown = () => useMedia("(min-width: 1181px)");

/**
 * Scrolls so `el`'s top sits `gap` px under the case shell's sticky chrome (the top bar, and the step line on a phone),
 * never past the top. Instant when the user asked for reduced motion, else smooth.
 */
export function scrollUnderHeader(el: Element, gap = 16) {
  // the case shell's sticky chrome: the top bar, and on a phone the step line under it (globals.css --case-head)
  const sticky = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--case-head")) || 0;
  const top = Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - sticky - gap));
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
}

/** The one primary action pinned to the bottom of the screen on phones (in the page's flow from md up). Opaque paper,
 *  as the action bar is (T9b review E2; V3 final fix M2): page text never shows through it. */
export const STICKY_BAR =
  "max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-[var(--app-gutter)] max-md:border-t max-md:border-line max-md:bg-paper max-md:px-[var(--app-gutter)] max-md:pt-3 max-md:pb-[calc(12px+env(safe-area-inset-bottom))]";

const rootClasses = new Map<string, number>();
/**
 * Puts `name` on <html> while the calling component is shown, counted, so two screens that overlap during a navigation
 * never take it off each other. React runs an effect's cleanup when the router hides a kept screen (cacheComponents
 * Activity), so the class follows what is on screen, where a CSS :has() would also match the hidden copies.
 */
export function useRootClass(name: string) {
  useEffect(() => {
    const root = document.documentElement;
    rootClasses.set(name, (rootClasses.get(name) ?? 0) + 1);
    root.classList.add(name);
    return () => {
      const n = (rootClasses.get(name) ?? 1) - 1;
      rootClasses.set(name, n);
      if (n <= 0) root.classList.remove(name);
    };
  }, [name]);
}

/** useRootClass as an element, for a server component (a top bar) or a part that is only sometimes rendered. */
export function RootClass({ name }: { name: string }) {
  useRootClass(name);
  return null;
}
