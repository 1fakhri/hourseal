"use client";
import { createContext, useContext, type ReactNode, type Ref } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";

/** Where a case file is drawn: the right pane (from 1181 px) or the closed "Case details" disclosure below it. */
export type AsideMode = "pane" | "disclosure";
const AsideModeContext = createContext<AsideMode>("pane");
export const AsideModeProvider = AsideModeContext.Provider;
export const useAsideMode = () => useContext(AsideModeContext);

/**
 * The v3 app frame (design-direction-v3 §4 "App"): the top bar, the phone's step line, then a grid of the step rail,
 * the content and the case file, then the sticky action bar. Below 1180 px the case file folds into a closed
 * `details.casefile-m` under the step line (hidden while it holds nothing). `aside` is drawn in both places (each in its
 * own mode); a screen that sets its case file later portals into `paneRef` and `disclosureRef` instead (CaseShell).
 * `wide`: the content takes the case file's column too.
 */
export function AppShell({
  top,
  mstep,
  rail,
  aside,
  bar,
  wide = false,
  paneRef,
  disclosureRef,
  barRef,
  children,
}: {
  top: ReactNode;
  mstep?: ReactNode;
  rail?: ReactNode;
  aside?: ReactNode;
  bar?: ReactNode;
  wide?: boolean;
  paneRef?: Ref<HTMLDivElement>;
  disclosureRef?: Ref<HTMLDetailsElement>;
  barRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div className="app">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:text-ink focus:shadow-[var(--overlay-shadow)]"
      >
        {t.app.skipLink}
      </a>
      {top}
      {mstep}
      <div className="casefile-m-wrap">
        <details ref={disclosureRef} className="casefile-m">
          {aside && <AsideModeProvider value="disclosure">{aside}</AsideModeProvider>}
        </details>
      </div>
      <div className="app-body">
        {rail ?? <div aria-hidden="true" />}
        <main id="main" tabIndex={-1} className={cn("main", wide && "main-wide")}>
          {children}
        </main>
        {!wide && (
          <div ref={paneRef} className="app-aside">
            {aside && <AsideModeProvider value="pane">{aside}</AsideModeProvider>}
          </div>
        )}
      </div>
      <div ref={barRef} className="contents">
        {bar}
      </div>
    </div>
  );
}
