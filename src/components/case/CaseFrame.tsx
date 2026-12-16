"use client";
import type { ReactNode } from "react";
import { useParams, usePathname } from "next/navigation";
import { STEPS, type StepPath } from "@/lib/case/steps";
import type { LocalCase } from "@/lib/store/db";
import { BareShell, CaseLoadError, CaseShell, CaseSkeleton, MissingCase } from "./CaseChrome";
import { useLocalCase } from "./hooks";

/**
 * The case id in the URL (/case/[id]/...), read on the client. A client navigation already has the URL, so a step opened
 * from another renders at once; a page that read `params` on the server waited for the server's answer and showed its
 * loading frame meanwhile (the blank flash between Evidence and Check). Suspends while prerendering: the page wraps it.
 */
export function useCaseId(): string {
  return useParams<{ id: string }>().id;
}

export type CaseUpdate = (next: LocalCase) => Promise<void>;

/** The step screen this route is ("/case/[id]/review" → "review"); none on the case home. */
function stepAt(pathname: string | null): StepPath | undefined {
  const last = pathname?.split("/").filter(Boolean).at(-1);
  return STEPS.find((s) => s.path === last)?.path;
}

/**
 * Loads the case from this device and renders the case shell around it (CaseShell), or the state it is in (loading,
 * not on this device, storage error). Check's open question comes from the screen (CaseCheckRail).
 */
export function CaseFrame({
  id,
  wide = false,
  children,
}: {
  id: string;
  wide?: boolean;
  children: (c: LocalCase, update: CaseUpdate) => ReactNode;
}) {
  const lc = useLocalCase(id);
  const at = stepAt(usePathname());

  if (lc.state === "ready")
    return (
      <CaseShell c={lc.c} at={at} wide={wide}>
        {/* the screens' parts are siblings, one 32 px gap apart */}
        <div className="flex flex-col gap-8">{children(lc.c, lc.update)}</div>
      </CaseShell>
    );
  return (
    <BareShell wide={wide}>
      {lc.state === "loading" ? <CaseSkeleton /> : lc.state === "missing" ? <MissingCase /> : <CaseLoadError onRetry={lc.retry} />}
    </BareShell>
  );
}
