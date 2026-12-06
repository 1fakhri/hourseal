import Link from "next/link";
import type { ReactNode } from "react";
import { FolderOpen } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Container } from "./Container";
import { LogoMark } from "./LogoMark";

/**
 * The shared header: skip link, logo + "GoldenHour", optional extra content (the golden-hour clock on case
 * pages) and a "My cases" link. `sticky` pins it with a paper backdrop (case pages); `below` renders under the
 * bar inside the sticky area (the demo ribbon).
 */
export function SiteHeader({
  sticky = false,
  transparent = false,
  compact = false,
  publicLabel,
  children,
  below,
}: {
  /** the public verify page: no "My cases" (the viewer may not be the case's owner), this label instead */
  publicLabel?: string;
  sticky?: boolean;
  transparent?: boolean;
  /** case pages on small phones: the wordmark and "My cases" text give way to the clock */
  compact?: boolean;
  children?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <header
      className={cn(
        sticky && "sticky top-0 z-30",
        transparent ? "bg-transparent" : "border-b border-line bg-paper/95 backdrop-blur supports-[backdrop-filter]:bg-paper/85",
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-3 focus:font-medium focus:text-accent-ink focus:shadow-[var(--shadow-overlay)]"
      >
        {t.app.skipLink}
      </a>
      <Container className="flex min-h-16 items-center justify-between gap-3">
        <Link
          href="/"
          aria-label={compact ? t.app.homeLink : undefined}
          className="-ml-2 inline-flex min-h-12 items-center gap-2.5 rounded-control px-2 font-semibold tracking-tight text-ink"
        >
          <LogoMark />
          <span className={cn(compact && "max-[379px]:sr-only")}>{t.app.name}</span>
        </Link>
        <div className="flex items-center gap-1 sm:gap-3">
          {children}
          {publicLabel ? (
            <span className="text-small font-medium text-ink-secondary">{publicLabel}</span>
          ) : (
          <Link
            href="/cases"
            className="-mr-2 inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control px-3 text-small font-medium text-accent-ink transition-colors duration-150 hover:bg-accent-wash"
          >
            <FolderOpen size={20} aria-hidden="true" />
            <span className={cn(compact && "max-sm:sr-only")}>{t.app.myCases}</span>
          </Link>
          )}
        </div>
      </Container>
      {below}
    </header>
  );
}
