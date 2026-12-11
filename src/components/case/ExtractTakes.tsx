"use client";
// The line above the extraction's step list (U10 item 4). Most runs answer in about 10 seconds, but by design a slow
// model may still answer later (each call has 12 s, and a new one may start up to 20 s in; then the rules fill what
// they can), so after 15 s the line says the AI is slow instead of still promising 10 seconds.
import { useEffect, useState } from "react";
import { t } from "@/i18n";

export const SLOW_AFTER_MS = 15_000;

/** Mounted while an extraction runs: each new extraction starts with the 10-second line. */
export function ExtractTakes() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <p aria-live="polite" className="text-small text-ink-secondary">
      {slow ? t.evidence.extract.slow : t.evidence.extract.takes}
    </p>
  );
}
