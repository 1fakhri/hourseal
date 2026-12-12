import Link from "next/link";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { LogoMark } from "./LogoMark";

/**
 * The header (handoff "Header with the clock band"): the skip link, the mark and the wordmark "HourSeal", then "My
 * cases" as a text link (or `publicLabel` on the public verify page). One row on the wrap's left edge, 64 px tall.
 * `clock`: case screens put the golden-hour band and numerals between them (two grid cells: GoldenHourClock compact),
 * and the wordmark gives way below 640 px. `sticky` pins it (case screens). `bare`: no rule under it (the landing).
 */
export function SiteHeader({
  sticky = false,
  bare = false,
  publicLabel,
  clock,
  below,
}: {
  sticky?: boolean;
  bare?: boolean;
  /** the public verify page: no "My cases" (the viewer may not be the case's owner), this label instead */
  publicLabel?: string;
  clock?: ReactNode;
  /** a case screen's subbar (the steps): inside the sticky header, above its one rule */
  below?: ReactNode;
}) {
  return (
    <header data-case-head={sticky || undefined} className={cn("bg-ground", !bare && "border-b border-line", sticky && "sticky top-0 z-30")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-3 focus:font-medium focus:text-brand focus:shadow-[var(--overlay-shadow)]"
      >
        {t.app.skipLink}
      </a>
      <div className={cn("hs-wrap", clock ? "case-top" : "site-top")}>
        <Link href="/" aria-label={t.app.homeLink} className="brand">
          <LogoMark />
          <span className="brand-word">{t.app.name}</span>
        </Link>
        {clock}
        {publicLabel ? (
          <span className="text-small font-medium text-ink-2">{publicLabel}</span>
        ) : (
          <Link href="/cases" className="link cases-link">
            {t.app.myCases}
          </Link>
        )}
      </div>
      {below}
    </header>
  );
}
