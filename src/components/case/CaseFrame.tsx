"use client";
import type { ReactNode } from "react";
import type { LocalCase } from "@/lib/store/db";
import { DemoRibbon } from "@/components/shell/DemoRibbon";
import { CaseLayout, CaseLoadError, CaseSkeleton, ClockSkeleton, MissingCase } from "./CaseChrome";
import { GoldenHourClock } from "./GoldenHourClock";
import { useLocalCase } from "./hooks";

export type CaseUpdate = (next: LocalCase) => Promise<void>;

/**
 * Loads the case from this device and renders the case layout around it: the golden-hour clock in the sticky
 * header (the case home shows it as its hero instead), the demo ribbon for demo cases, and every state (loading, not on this device, storage error).
 */
export function CaseFrame({
  id,
  wide = false,
  heroClock = false,
  children,
}: {
  id: string;
  wide?: boolean;
  /** the case home shows the clock as its hero, so the header carries none */
  heroClock?: boolean;
  children: (c: LocalCase, update: CaseUpdate) => ReactNode;
}) {
  const lc = useLocalCase(id);

  if (lc.state === "ready") {
    const c = lc.c;
    return (
      <CaseLayout wide={wide} clock={heroClock ? null : <GoldenHourClock c={c} variant="compact" />} ribbon={c.isDemo ? <DemoRibbon /> : null}>
        {children(c, lc.update)}
      </CaseLayout>
    );
  }
  return (
    <CaseLayout wide={wide} clock={lc.state === "loading" && !heroClock ? <ClockSkeleton /> : null}>
      {lc.state === "loading" ? <CaseSkeleton /> : lc.state === "missing" ? <MissingCase /> : <CaseLoadError onRetry={lc.retry} />}
    </CaseLayout>
  );
}
