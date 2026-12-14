"use client";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { STEPS, type StepPath } from "@/lib/case/steps";
import type { LocalCase } from "@/lib/store/db";
import { BareShell, CaseLoadError, CaseShell, CaseSkeleton, MissingCase } from "./CaseChrome";
import { useLocalCase } from "./hooks";

export type CaseUpdate = (next: LocalCase) => Promise<void>;

/** The step screen this route is ("/case/[id]/review" → "review"); none on the case home. */
function stepAt(pathname: string | null): StepPath | undefined {
  const last = pathname?.split("/").filter(Boolean).at(-1);
  return STEPS.find((s) => s.path === last)?.path;
}

/**
 * Loads the case from this device and renders the case shell around it (CaseShell), or the state it is in (loading,
 * not on this device, storage error). `heroClock` and `flow` are kept for the screens that pass them; the v3 shell has
 * one layout and the clock always sits in the top bar. Check's open question (CaseShell `sub`) is set by Task 4.
 */
export function CaseFrame({
  id,
  wide = false,
  children,
}: {
  id: string;
  wide?: boolean;
  flow?: boolean;
  heroClock?: boolean;
  children: (c: LocalCase, update: CaseUpdate) => ReactNode;
}) {
  const lc = useLocalCase(id);
  const at = stepAt(usePathname());

  if (lc.state === "ready")
    return (
      <CaseShell c={lc.c} at={at} wide={wide}>
        {/* the screens' parts are siblings, one 32 px gap apart (as in v2) until each screen is rebuilt */}
        <div className="flex flex-col gap-8">{children(lc.c, lc.update)}</div>
      </CaseShell>
    );
  return (
    <BareShell wide={wide}>
      {lc.state === "loading" ? <CaseSkeleton /> : lc.state === "missing" ? <MissingCase /> : <CaseLoadError onRetry={lc.retry} />}
    </BareShell>
  );
}
