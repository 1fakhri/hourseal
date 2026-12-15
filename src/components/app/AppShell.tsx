"use client";
import { createContext, useContext, useEffect, useRef, type ReactNode, type Ref, type RefObject } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { RootClass } from "@/ui/client";

/** Where a case file is drawn: the right pane (from 1181 px) or the closed "Case details" disclosure below it. */
export type AsideMode = "pane" | "disclosure";
const AsideModeContext = createContext<AsideMode>("pane");
export const AsideModeProvider = AsideModeContext.Provider;
export const useAsideMode = () => useContext(AsideModeContext);

/** The last screen faded in (its path), across the screens the router keeps: a step change is a different path. */
let lastPath: string | null = null;
const fades = new WeakMap<Element, Animation>();

/**
 * The page's content fades up 8 px over 200 ms (design-direction-v3 §7 "Pages"), once: while a fade is still running on
 * the element, that one stands (a step change that is also a new Check page fades once). Nothing under reduced motion,
 * where the content is simply there.
 */
export function fadeUp(el: HTMLElement | null) {
  if (!el || typeof el.animate !== "function") return;
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (fades.get(el)?.playState === "running") return;
  fades.set(
    el,
    el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }),
  );
}

/** This shell's <main>, for a screen that changes its page in place (Check's ?q=): fade it, focus its heading. */
const MainContext = createContext<RefObject<HTMLElement | null> | null>(null);
export const useMain = () => useContext(MainContext);

/** "Skip to main content", shown on focus: the first stop on every app page. */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:text-ink focus:shadow-[var(--shadow-paper)]"
    >
      {t.app.skipLink}
    </a>
  );
}

/**
 * The v3 app frame (design-direction-v3 §4 "App"): the top bar, the phone's step line, then a grid of the step rail,
 * the content and the case file, then the sticky action bar. Below 1180 px the case file folds into a closed
 * `details.casefile-m` under the step line (hidden while it holds nothing). `aside` is drawn in both places (each in its
 * own mode); a screen that sets its case file later portals into `paneRef` and `disclosureRef` instead (CaseShell).
 * `wide`: the content takes the case file's column too. `footer`: the plain legal line (SiteFooter) on the public
 * pages, after the action bar. On a step change (another path) the content fades up once (fadeUp), never on the first
 * screen of a visit; `fade` false: a loading frame (its content would only be swapped for the screen's own).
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
  footer,
  fade = true,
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
  footer?: ReactNode;
  fade?: boolean;
  children: ReactNode;
}) {
  const main = useRef<HTMLElement>(null);
  // runs when the screen is shown: each route has its own shell, so on a navigation, and again when the router shows a
  // kept screen (Back). The path is read here, not with usePathname (a client hook would hold up prerendering the shell).
  useEffect(() => {
    if (!fade) return;
    const path = window.location.pathname;
    const from = lastPath;
    lastPath = path;
    if (from === null || from === path) return;
    fadeUp(main.current);
    // the clicked control went with the old screen: the new screen's heading takes the focus, so a screen reader lands
    // on the new page (V3 final fix M3), its main when it has none yet
    const h1 = main.current?.querySelector<HTMLElement>("h1");
    if (h1) h1.tabIndex = -1;
    (h1 ?? main.current)?.focus({ preventScroll: true });
  }, [fade]);
  return (
    <div className="app">
      <SkipLink />
      {top}
      {mstep}
      {/* the step line's height joins the top bar's in the scroll offset (base.css html.has-mstep), while it is shown */}
      {mstep && <RootClass name="has-mstep" />}
      <div className="casefile-m-wrap">
        <details ref={disclosureRef} className="casefile-m">
          {aside && <AsideModeProvider value="disclosure">{aside}</AsideModeProvider>}
        </details>
      </div>
      <div className="app-body">
        {rail ?? <div aria-hidden="true" />}
        <main ref={main} id="main" tabIndex={-1} className={cn("main", wide && "main-wide")}>
          <MainContext.Provider value={main}>{children}</MainContext.Provider>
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
      {footer}
    </div>
  );
}

/**
 * The phone's line under the top bar on a screen that is not a case step ("New case, 3 questions", "My cases, on this
 * phone"): the `.mstep` look without the step bars. A region named by its own words, so nothing sits outside a landmark.
 */
export function PageLine({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section className="mstep" aria-labelledby={id}>
      <span id={id}>{children}</span>
    </section>
  );
}
