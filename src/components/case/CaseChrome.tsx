import type { ReactNode } from "react";
import { ArrowClockwise, Plus } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";

/**
 * The layout of every case screen: the sticky header with the clock band, the subbar (demo line and steps), then the
 * content on the wrap's left edge: a 640 px task column, or (`wide`) the full 1120 px grid for a screen that lays out
 * its own columns.
 */
export function CaseLayout({
  clock,
  subbar,
  wide = false,
  children,
}: {
  clock?: ReactNode;
  subbar?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader sticky clock={clock ?? <ClockSkeleton empty />} />
      {subbar}
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <div className="hs-wrap pb-6 pt-5 lg:pt-6">
          <div className={cn("flex flex-col gap-8", !wide && "max-w-[640px]")}>{children}</div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/** The header's two clock cells while the case loads (`empty`: a case with no clock in the header keeps the grid). */
export function ClockSkeleton({ empty = false }: { empty?: boolean }) {
  if (empty)
    return (
      <>
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </>
    );
  return (
    <>
      <span aria-hidden="true" className="gh-skeleton block h-2 rounded-full" />
      <span aria-hidden="true" className="gh-skeleton block h-7 w-16 rounded-[4px]" />
    </>
  );
}

/** Shaped like the case home: title, the clock, a section, the next step. Static shapes, no spinner. */
export function CaseSkeleton() {
  return (
    <div role="status" aria-label={t.caseHome.loading} className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <span className="gh-skeleton block h-4 w-48 rounded-full" />
        <span className="gh-skeleton block h-9 w-64 rounded-[4px]" />
      </div>
      <span className="gh-skeleton block h-16 w-56 rounded-[4px]" />
      <span className="gh-skeleton block h-2 w-full max-w-[640px] rounded-full" />
      <div className="flex flex-col gap-3 border-t border-line pt-6">
        <span className="gh-skeleton block h-6 w-40 rounded-[4px]" />
        <span className="gh-skeleton block h-4 w-full max-w-[480px] rounded-full" />
        <span className="gh-skeleton block h-[52px] w-56 rounded-[10px]" />
      </div>
    </div>
  );
}

/** The case is stored on another phone (or was deleted): say so, and the two ways on. No icon tile, no box. */
export function MissingCase() {
  const m = t.caseHome.missing;
  return (
    <div className="flex flex-col items-start">
      <h1>{m.title}</h1>
      <p className="lead text-ink-2">{m.body}</p>
      <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-7">
        <ButtonLink href="/start" className="w-full sm:w-auto">
          <Plus aria-hidden="true" />
          {m.cta}
        </ButtonLink>
        <ButtonLink href="/cases" variant="ghost" className="self-start sm:self-auto">
          {m.list}
        </ButtonLink>
      </div>
    </div>
  );
}

/** The device store refused (a private window): what happened, and Try again. */
export function CaseLoadError({ onRetry }: { onRetry: () => void }) {
  const m = t.caseHome.loadError;
  return (
    <div role="alert" className="flex flex-col items-start">
      <h1>{m.title}</h1>
      <p className="lead text-ink-2">{m.body}</p>
      <Button variant="secondary" onClick={onRetry} className="mt-6">
        <ArrowClockwise aria-hidden="true" />
        {m.retry}
      </Button>
    </div>
  );
}
