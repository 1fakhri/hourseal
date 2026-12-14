"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { useRootClass } from "@/ui/client";

/**
 * The sticky action bar (design-direction-v3 §4): on the content column, Back (quiet) on the left, a short count or
 * time note, then the screen's one primary action on the right. On a phone Back and the primary share the row and the
 * note is hidden. Screens put it in place with CaseBar.
 */
export function ActionBar({
  back,
  count,
  primary,
}: {
  back?: { label: string; href?: string; onClick?: () => void };
  count?: ReactNode;
  primary: ReactNode;
}) {
  // the bottom scroll offset (base.css html.case-actionbar), only while this bar is on screen
  useRootClass("case-actionbar");
  return (
    <div className="actionbar">
      <div className="actionbar-in">
        <div />
        <div className="actionbar-row">
          {back &&
            (back.href ? (
              <Link href={back.href} className="btn btn-quiet">
                {back.label}
              </Link>
            ) : (
              <Button variant="quiet" onClick={back.onClick}>
                {back.label}
              </Button>
            ))}
          {count && <span className="count">{count}</span>}
          {/* with Back, the primary sits at the right end; alone (start.html), at the start of the content column */}
          <div className={cn("flex shrink-0 max-[720px]:flex-1 max-[720px]:[&>*]:flex-1", !count && back && "ml-auto")}>{primary}</div>
        </div>
        <div />
      </div>
    </div>
  );
}
