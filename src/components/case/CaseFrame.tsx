"use client";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { LocalCase } from "@/lib/store/db";
import { CaseLayout, CaseLoadError, CaseSkeleton, ClockSkeleton, MissingCase } from "./CaseChrome";
import { GoldenHourClock } from "./GoldenHourClock";
import { STEPS, StepBar, type StepPath } from "./ProgressRail";
import { useLocalCase } from "./hooks";

export type CaseUpdate = (next: LocalCase) => Promise<void>;

/** The step screen this route is ("/case/[id]/review" → "review"); none on the case home. */
function stepAt(pathname: string | null): StepPath | undefined {
  const last = pathname?.split("/").filter(Boolean).at(-1);
  return STEPS.find((s) => s.path === last)?.path;
}

/**
 * Loads the case from this device and renders the case layout around it: the golden-hour clock in the sticky header
 * (the case home shows it as its hero instead), the subbar with the demo line (demo cases) and the steps, and every
 * state (loading, not on this device, storage error).
 */
export function CaseFrame({
  id,
  wide = false,
  flow = false,
  heroClock = false,
  children,
}: {
  id: string;
  wide?: boolean;
  /** the parts in the page grid themselves (CaseLayout `flow`) */
  flow?: boolean;
  /** the case home shows the clock as its hero, so the header carries none */
  heroClock?: boolean;
  children: (c: LocalCase, update: CaseUpdate) => ReactNode;
}) {
  const lc = useLocalCase(id);
  const at = stepAt(usePathname());

  if (lc.state === "ready") {
    const c = lc.c;
    return (
      <CaseLayout
        wide={wide}
        rail
        flow={flow}
        clock={heroClock ? <ClockSkeleton empty /> : <GoldenHourClock c={c} variant="compact" />}
        subbar={<StepBar c={c} at={at} />}
      >
        {children(c, lc.update)}
      </CaseLayout>
    );
  }
  return (
    <CaseLayout wide={wide} rail flow={flow} clock={lc.state === "loading" && !heroClock ? <ClockSkeleton /> : <ClockSkeleton empty />}>
      {lc.state === "loading" ? <CaseSkeleton /> : lc.state === "missing" ? <MissingCase /> : <CaseLoadError onRetry={lc.retry} />}
    </CaseLayout>
  );
}
