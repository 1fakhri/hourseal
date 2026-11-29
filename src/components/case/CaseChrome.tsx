import type { ReactNode } from "react";
import { ArrowClockwise, DeviceMobileSlash, Plus, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { Container } from "@/components/shell/Container";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";

/**
 * The layout of every case screen: sticky header (with the clock), optional ribbon, the 640 px task column
 * (`wide`: the 1120 px content width, for the review screen's source | fields split on desktop).
 */
export function CaseLayout({
  clock,
  ribbon,
  wide = false,
  children,
}: {
  clock?: ReactNode;
  ribbon?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader sticky compact below={ribbon}>
        {clock}
      </SiteHeader>
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Container width={wide ? "content" : "task"} className="flex flex-col gap-6 pb-16 pt-6 md:gap-8 md:pt-10">
          {children}
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}

export function ClockSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col items-end gap-1.5">
      <span className="gh-skeleton h-3 w-24 rounded-full" />
      <span className="gh-skeleton h-6 w-20 rounded-control" />
    </div>
  );
}

/** Shaped like the case home: title, urgent panel, rail, next step. */
export function CaseSkeleton() {
  return (
    <div role="status" aria-label={t.caseHome.loading} className="flex flex-col gap-6 md:gap-8">
      <div className="flex flex-col gap-2">
        <span className="gh-skeleton h-4 w-48 rounded-full" />
        <span className="gh-skeleton h-8 w-40 rounded-control" />
      </div>
      <div className="gh-skeleton h-44 rounded-panel" />
      <div className="grid grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="flex flex-col items-center gap-2">
            <span className="gh-skeleton size-10 rounded-full" />
            <span className="gh-skeleton h-3 w-14 rounded-full" />
          </span>
        ))}
      </div>
      <div className="h-40 rounded-panel border border-line bg-surface" />
    </div>
  );
}

export function MissingCase() {
  const m = t.caseHome.missing;
  return (
    <Panel className="flex flex-col items-start gap-4">
      <span className="grid size-12 place-items-center rounded-full bg-check-wash text-check">
        <DeviceMobileSlash size={24} aria-hidden="true" />
      </span>
      <h1>{m.title}</h1>
      <p className="text-ink-secondary">{m.body}</p>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <ButtonLink href="/start" className="w-full sm:w-auto">
          <Plus size={20} aria-hidden="true" />
          {m.cta}
        </ButtonLink>
        <ButtonLink href="/cases" variant="secondary" className="w-full sm:w-auto">
          {m.list}
        </ButtonLink>
      </div>
    </Panel>
  );
}

export function CaseLoadError({ onRetry }: { onRetry: () => void }) {
  const m = t.caseHome.loadError;
  return (
    <Panel role="alert" className="flex flex-col items-start gap-4">
      <span className="grid size-12 place-items-center rounded-full bg-mismatch-wash text-mismatch">
        <WarningOctagon size={24} aria-hidden="true" />
      </span>
      <h1>{m.title}</h1>
      <p className="text-ink-secondary">{m.body}</p>
      <Button variant="secondary" onClick={onRetry}>
        <ArrowClockwise size={20} aria-hidden="true" />
        {m.retry}
      </Button>
    </Panel>
  );
}
