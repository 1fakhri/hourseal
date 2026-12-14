import Link from "next/link";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { LogoMark } from "./LogoMark";

/**
 * The header of the pages not yet on the v3 app shell (landing, sample case chooser, My cases, start, verify): the skip
 * link, the petrol mark and the wordmark "HourSeal", then "My cases" (or `publicLabel` on the public verify page). One
 * row on the wrap's left edge, 64 px tall, on white. `bare`: no rule under it (the landing). Case screens use CaseShell.
 */
export function SiteHeader({
  bare = false,
  publicLabel,
}: {
  bare?: boolean;
  /** the public verify page: no "My cases" (the viewer may not be the case's owner), this label instead */
  publicLabel?: string;
}) {
  return (
    <header className={cn("bg-paper", !bare && "border-b border-line")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-3 focus:font-semibold focus:text-ink focus:shadow-[var(--overlay-shadow)]"
      >
        {t.app.skipLink}
      </a>
      <div className="hs-wrap site-top">
        <Link href="/" aria-label={t.app.homeLink} className="brand">
          <LogoMark />
          <span className="wordmark">{t.app.name}</span>
        </Link>
        {publicLabel ? (
          <span className="text-small font-medium text-ink-2">{publicLabel}</span>
        ) : (
          <Link href="/cases" className="link cases-link">
            {t.app.myCases}
          </Link>
        )}
      </div>
    </header>
  );
}
