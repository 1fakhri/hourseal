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

/** The one primary action pinned to the bottom of the screen on phones (in the page's flow from md up). */
export const STICKY_BAR =
  "max-md:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-5 max-md:border-t max-md:border-line max-md:bg-paper/95 max-md:px-5 max-md:py-3 max-md:backdrop-blur";
