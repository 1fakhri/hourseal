import { Anek_Latin, Mukta, Source_Serif_4, Roboto, IBM_Plex_Mono, Kalam } from "next/font/google";

// The type system (build/mockups/handoff.md §1). Each face has one job; never use one outside it.

// Headlines, the wordmark and the clock numerals only. Variable: wght 100–800, wdth 75–125.
export const display = Anek_Latin({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-display", display: "swap" });
// Every interface and body string. ₹ (U+20B9) lives in Mukta's latin-ext subset: keep it in `subsets` so it is preloaded.
export const sans = Mukta({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"], variable: "--font-sans", display: "swap" });
// The bank letter and the police chronology only.
export const serif = Source_Serif_4({ subsets: ["latin", "latin-ext"], axes: ["opsz"], variable: "--font-serif", display: "swap" });
// The receipt artefact only.
export const pay = Roboto({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "700"], variable: "--font-pay", display: "swap" });
// Standalone identifier fields only: a label/value field or a copy target (UTR in a form, UPI ID in a form, SHA-256, verify URL).
export const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });
// The investigator's handwriting along the landing's pen line only (taste-6 ruling 5: "the annotation written by hand").
// Kalam is from the Indian Type Foundry and has its own ₹. Not preloaded: it is one short line below the headline.
export const hand = Kalam({ subsets: ["latin", "latin-ext"], weight: ["400"], variable: "--font-hand", display: "swap", preload: false });

/** All six `.variable` classes, for `<html>`. */
export const fontVariables = [display, sans, serif, pay, mono, hand].map((f) => f.variable).join(" ");
