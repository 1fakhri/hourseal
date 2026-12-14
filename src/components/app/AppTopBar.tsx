import Link from "next/link";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { LogoMark } from "@/components/shell/LogoMark";

/** The mark and the wordmark, home. */
export function Brand() {
  return (
    <Link href="/" aria-label={t.app.homeLink} className="brand">
      <LogoMark />
      <span className="wordmark">{t.app.name}</span>
    </Link>
  );
}

/**
 * The app's 64 px top bar (56 on a phone) without a case: the brand, then "My cases" on the right. A case screen's
 * own bar (CaseTopBar) adds the case's name, the clock and the close button. `children`: anything between.
 */
export function AppTopBar({ children, right }: { children?: ReactNode; right?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        <Brand />
        {children}
        <div className="topbar-right">
          {right ?? (
            <Link href="/cases" className="plain">
              {t.app.myCases}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
