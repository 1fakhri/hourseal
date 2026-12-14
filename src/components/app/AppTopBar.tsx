import Link from "next/link";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { LogoMark } from "@/components/shell/LogoMark";
import { RootClass } from "@/ui/client";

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
 * The app's 64 px top bar (56 on a phone) without a case: the brand, then an optional divider and `title` ("New case";
 * hidden on a phone, where the step line says it), then `right` (default "My cases"). A case screen's own bar
 * (CaseTopBar) adds the case's name, the clock and the close button.
 */
export function AppTopBar({ title, right }: { title?: ReactNode; right?: ReactNode }) {
  return (
    <header className="topbar">
      {/* the page's scroll offset clears this sticky bar (base.css html.has-topbar) */}
      <RootClass name="has-topbar" />
      <div className="topbar-in">
        <Brand />
        {title && (
          <>
            <span className="divider" aria-hidden="true" />
            <span className="case-name">{title}</span>
          </>
        )}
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
