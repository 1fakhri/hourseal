"use client";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { t } from "@/i18n";
import { caseName } from "@/lib/case/caseFile";
import type { CheckSub, StepPath } from "@/lib/case/steps";
import type { LocalCase } from "@/lib/store/db";
import { AppShell, AsideModeProvider } from "@/components/app/AppShell";
import { AppTopBar } from "@/components/app/AppTopBar";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Icon } from "@/ui/Icon";
import { CaseTopBar } from "./CaseTopBar";
import { MobileStep, StepRail } from "./StepRail";
import { CaseDataProvider, useCaseDataLoad } from "./step";

/** Check's questions as the rail lists them: the case's own pages (checkPages) and the open one. */
type CheckRail = { sub: CheckSub; subs: readonly CheckSub[] };
type Targets = {
  pane: HTMLElement | null;
  disclosure: HTMLElement | null;
  bar: HTMLElement | null;
  setCheck: (v: CheckRail | null) => void;
};
const ShellTargets = createContext<Targets>({
  pane: null,
  disclosure: null,
  bar: null,
  setCheck: () => {},
});

/**
 * Every case screen's frame (design-direction-v3 §4 "App"): the case's top bar with the pie clock, the phone's step
 * line, the step rail, the content, and the case file and action bar the screen sets with CaseAside and CaseBar.
 * `at`: the screen's own step (none on the case home); `sub`: Check's open question. Loads the case's data once and
 * shares it with the screen (CaseDataProvider), so the name in the top bar ("Meera's case" once the victim is chosen)
 * follows the screen's saves.
 */
export function CaseShell({
  c,
  at,
  sub,
  wide = false,
  children,
}: {
  c: LocalCase;
  at?: StepPath;
  sub?: CheckSub;
  wide?: boolean;
  children: ReactNode;
}) {
  // the one load of the case's data on this screen, shared with the screen (useCaseData), so a save there renames the case here
  const d = useCaseDataLoad(c.id);
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [disclosure, setDisclosure] = useState<HTMLDetailsElement | null>(null);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [check, setCheck] = useState<CheckRail | null>(null);
  const targets = useMemo(
    () => ({ pane, disclosure, bar, setCheck }),
    [pane, disclosure, bar],
  );
  return (
    <CaseDataProvider caseId={c.id} handle={d}>
      <ShellTargets.Provider value={targets}>
        <AppShell
          top={
            <CaseTopBar
              c={c}
              name={caseName(c, d.state === "ready" ? d.data : undefined)}
            />
          }
          mstep={<MobileStep c={c} at={at} />}
          rail={<StepRail c={c} at={at} sub={check?.sub ?? sub} subs={check?.subs} />}
          wide={wide}
          paneRef={setPane}
          disclosureRef={setDisclosure}
          barRef={setBar}
        >
          {children}
        </AppShell>
      </ShellTargets.Provider>
    </CaseDataProvider>
  );
}

/** The screen's case file: drawn in the right pane and in the "Case details" disclosure below 1180 px. */
export function CaseAside({ children }: { children: ReactNode }) {
  const { pane, disclosure } = useContext(ShellTargets);
  return (
    <>
      {pane &&
        createPortal(
          <AsideModeProvider value="pane">{children}</AsideModeProvider>,
          pane,
        )}
      {disclosure &&
        createPortal(
          <AsideModeProvider value="disclosure">{children}</AsideModeProvider>,
          disclosure,
        )}
    </>
  );
}

/**
 * Content for the right pane alone (from 1181 px), never the "Case details" disclosure: for a screen that draws the same
 * part in its own flow below 1181 px (Seal's "Your seal", which must never hide in a closed disclosure).
 */
export function CasePane({ children }: { children: ReactNode }) {
  const { pane } = useContext(ShellTargets);
  return pane ? createPortal(children, pane) : null;
}

/** Check's questions in the rail: the case's own pages (two when nothing disagrees) and the one on screen. */
export function CaseCheckRail({ sub, subs }: CheckRail) {
  const { setCheck } = useContext(ShellTargets);
  const key = subs.join(",");
  useEffect(() => {
    setCheck({ sub, subs: key.split(",") as CheckSub[] });
    return () => setCheck(null);
  }, [setCheck, sub, key]);
  return null;
}

/** The screen's sticky action bar (ActionBar), at the foot of the app frame. */
export function CaseBar({ children }: { children: ReactNode }) {
  const { bar } = useContext(ShellTargets);
  return bar ? createPortal(children, bar) : null;
}

/** The frame while there is no case to show (loading, not on this device, storage error): the top bar, no steps. */
export function BareShell({
  wide = false,
  children,
}: {
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    // a loading frame: the screen's own shell fades in when it comes
    <AppShell top={<AppTopBar />} wide={wide} fade={false}>
      {children}
    </AppShell>
  );
}

/** Shaped like the case home: title, the clock, a section, the next step. Static shapes, no spinner. */
export function CaseSkeleton() {
  return (
    <div
      role="status"
      aria-label={t.caseHome.loading}
      className="flex flex-col gap-8"
    >
      <div className="flex flex-col gap-3">
        <span className="gh-skeleton block h-4 w-48 rounded-full" />
        <span className="gh-skeleton block h-9 w-64 rounded-[4px]" />
      </div>
      <span className="gh-skeleton block h-16 w-56 rounded-[4px]" />
      <span className="gh-skeleton block h-2 w-full max-w-[640px] rounded-full" />
      <div className="flex flex-col gap-3 border-t border-line pt-6">
        <span className="gh-skeleton block h-6 w-40 rounded-[4px]" />
        <span className="gh-skeleton block h-4 w-full max-w-[480px] rounded-full" />
        <span className="gh-skeleton block h-[52px] w-56 rounded-full" />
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
      <p className="app-lead">{m.body}</p>
      <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-7">
        <ButtonLink href="/start" className="w-full sm:w-auto">
          <Icon name="plus" />
          {m.cta}
        </ButtonLink>
        <ButtonLink
          href="/cases"
          variant="text"
          className="self-start sm:self-auto"
        >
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
      <p className="app-lead">{m.body}</p>
      <Button variant="line" onClick={onRetry} className="mt-6">
        {m.retry}
      </Button>
    </div>
  );
}
