import { IBM_Plex_Mono, Mona_Sans } from "next/font/google";

// The v3 type (design-direction-v3 §2, §11): Mona Sans for everything, its width axis for the display voice.
// ₹ (U+20B9) lives in the latin-ext subset: keep it in `subsets` so it is preloaded (e2e/fonts.spec.ts checks it).
// Never turn on its tabular figures (a slashed-zero mono set): anything that ticks gets a fixed min-width instead.
export const sans = Mona_Sans({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-sans", display: "swap" });
// Standalone identifiers only: the hash, case IDs, the UPI ID and UTR in summary rows, and the [UPI-1] labels.
export const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });

/** Both `.variable` classes, for `<html>`. */
export const fontVariables = [sans, mono].map((f) => f.variable).join(" ");
