"use client";
// Small client-side facts shared by screens: hydration, touch, and the phone's sticky action bar.
import { useSyncExternalStore } from "react";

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

/**
 * Scrolls so `el`'s top sits `gap` px under the sticky header (the header and the demo ribbon are one sticky block),
 * never past the top. Instant when the user asked for reduced motion, else smooth.
 */
export function scrollUnderHeader(el: Element, gap = 16) {
  const header = document.querySelector("header");
  const sticky = header && getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().height : 0;
  const top = Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - sticky - gap));
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
}

/** The one primary action pinned to the bottom of the screen on phones (in the page's flow from md up). */
export const STICKY_BAR =
  "max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-line max-md:bg-ground/95 max-md:px-5 max-md:py-3 max-md:backdrop-blur";
