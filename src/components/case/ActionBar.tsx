"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { t } from "@/i18n";
import { Button, buttonClass } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { RootClass, useRootClass } from "@/ui/client";

/**
 * The sticky action bar (design-direction-v3 §4): on the content column, Back (quiet) on the left, a short count or
 * time note, then the screen's one primary action on the right. On a phone Back and the primary share the row and the
 * note is hidden. Screens put it in place with CaseBar.
 */
export function ActionBar({
  back,
  count,
  primary,
  phoneHidden = false,
  phoneNote,
}: {
  back?: { label: string; href?: string; onClick?: () => void };
  count?: ReactNode;
  primary: ReactNode;
  /** on a phone, step aside for a row of the page's own that is the sticky action now (the report's letter, R5) */
  phoneHidden?: boolean;
  /** on a phone only, a line over the row (the count is hidden there): a sample case's "this is a sample" by its call */
  phoneNote?: ReactNode;
}) {
  // the bottom scroll offset (base.css html.case-actionbar), only while this bar is on screen
  useRootClass("case-actionbar");
  // a count of 0 is a count: shown in its note, never a bare "0" in the row ({0 && …} renders the 0)
  const hasCount = count !== undefined && count !== null && count !== false && count !== "";
  return (
    // data-sticky-bar: the specs' and screenshots' hook for "the one primary pinned to the bottom"
    // a labelled region: the bar is drawn outside <main>, and every piece of content belongs to a landmark (axe "region")
    <div data-sticky-bar data-phone-hidden={phoneHidden || undefined} role="region" aria-label={t.shell.actionBar} className="actionbar">
      <div className="actionbar-in">
        <div />
        {/* the note makes the phone's bar taller: the page's bottom scroll offset grows with it (base.css) */}
        {phoneNote && <RootClass name="case-actionbar-note" />}
        {phoneNote && <p className="actionbar-note">{phoneNote}</p>}
        <div className="actionbar-row">
          {back &&
            (back.href ? (
              <Link href={back.href} className={buttonClass({ variant: "quiet" })}>
                {back.label}
              </Link>
            ) : (
              <Button variant="quiet" onClick={back.onClick}>
                {back.label}
              </Button>
            ))}
          {hasCount && <span className="count">{count}</span>}
          {/* with Back, the primary sits at the right end; alone (start.html), at the start of the content column */}
          <div className={cn("flex shrink-0 max-[720px]:flex-1 max-[720px]:[&>*]:flex-1", !hasCount && back && "ml-auto")}>{primary}</div>
        </div>
        <div />
      </div>
    </div>
  );
}
