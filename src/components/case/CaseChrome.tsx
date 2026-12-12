"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowClockwise, Plus } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";
import { MarkTarget, RailTarget } from "./EvidenceRail";

/**
 * The layout of every case screen: the sticky header with the clock band and, inside it, the subbar (demo line and
 * steps), so the steps stay on screen while the page scrolls (taste-7 ruling 13). Then the content on the wrap's left
 * edge: a 640 px task column, or (`wide`) the full grid for a screen that lays out its own columns. `rail` (every in-case
 * screen): from 1080 the content takes 8 of the 12 columns and the right 4 hold the seal, sticky under the header
 * (taste-9 ruling 1); under 1080 the seal is a mark beside the step tabs (ruling 3). Screens draw both with
 * `EvidenceRail`. `flow` (the evidence step): from 1080 the screen's top-level parts sit in the 12-column grid themselves,
 * the rail beside the first two (the heading and the task column) only, so a `.case-full` part below them (What the AI
 * sees) takes the full width once the rail has scrolled away with them (taste-10 ruling 4).
 */
export function CaseLayout({
  clock,
  subbar,
  wide = false,
  rail = false,
  flow = false,
  children,
}: {
  clock?: ReactNode;
  subbar?: ReactNode;
  wide?: boolean;
  rail?: boolean;
  flow?: boolean;
  children: ReactNode;
}) {
  const [railEl, setRailEl] = useState<HTMLElement | null>(null);
  // the step bar's seal mark (under 1080): the bar registers its slot, the screen's rail draws the seal into it
  const [markEl, setMarkEl] = useState<HTMLElement | null>(null);
  const mark = useMemo(() => ({ el: markEl, set: setMarkEl }), [markEl]);
  useCaseHead();
  return (
    <MarkTarget.Provider value={mark}>
      <SiteHeader sticky clock={clock ?? <ClockSkeleton empty />} below={subbar} />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <div className={cn("hs-wrap pt-5 lg:pt-8", rail && "case-cols", rail && flow && "case-flow")}>
          <div className={cn("case-main flex flex-col gap-8", !wide && !rail && "max-w-[640px]", !wide && rail && "max-lg:max-w-[640px]")}>
            <RailTarget.Provider value={railEl}>{children}</RailTarget.Provider>
          </div>
          {rail && (
            <div className="case-rail" aria-hidden="true">
              <div ref={setRailEl} className="case-rail-in" />
            </div>
          )}
        </div>
      </main>
      <SiteFooter />
    </MarkTarget.Provider>
  );
}

/**
 * Keeps `--case-head` (globals.css) at the sticky header's real height, so every sticky offset and scroll margin under
 * it (the rail, a beat brought into view) meets the header's rule exactly (R4 review I3, M1). The CSS holds a value per
 * breakpoint for the first paint; this corrects it whenever the header's height changes (a wrapped line, a font load).
 */
function useCaseHead() {
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("header[data-case-head]");
    if (!header) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--case-head", `${Math.round(header.getBoundingClientRect().height)}px`);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(header);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--case-head");
    };
  }, []);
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
