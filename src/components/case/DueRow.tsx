"use client";
import { fmt, t } from "@/i18n";
import { formatLeft, formatRelative } from "@/lib/case/format";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { cn } from "@/ui/cn";
import { useNow } from "./hooks";

/**
 * "Register on the portal by 7:05 PM tomorrow" + "23 h 59 m left": one sentence each, no middle-dot meta string. The
 * time left never breaks inside ("3 / days 23 h left"): it is its own nowrap span.
 */
export function dueText(text: string, left?: string, leftClass?: string) {
  if (!left) return text;
  return (
    <>
      {text}
      {". "}
      <span className={cn("num", leftClass)}>{left}</span>
    </>
  );
}

/**
 * One deadline, the same on the case home and the report: what is due and by when, as an absolute time that only
 * counts down ("Register on the portal by 7:05 PM tomorrow. 23 h 59 m left"), with where it counts from below.
 * Information, not a box: a row between rules. Overdue reads in red, in words (never colour alone).
 */
export function DueRow({ text, left, note, overdue, pending }: { text: string; left?: string; note?: string; overdue: boolean; pending?: boolean }) {
  return (
    <li className="flex flex-col gap-0.5 py-3" data-overdue={overdue || undefined} data-pending={pending || undefined}>
      <span className={cn(overdue ? "font-medium text-red" : "text-ink")}>
        {dueText(text, left, "font-semibold text-ink")}
      </span>
      {note && <span className="text-small text-ink-2">{note}</span>}
    </li>
  );
}

/** A case's deadlines as rows between rules (the report, and "What's due" on the Sealed page). */
export function DueList({ deadlines, tz, className }: { deadlines: RenderedPlaybook["deadlines"]; tz: string; className?: string }) {
  const now = useNow(60_000);
  const p = t.report;
  return (
    <ul className={cn("flex flex-col divide-y divide-line border-y border-line", className)}>
      {deadlines.map((d) => {
        const left = now ? Date.parse(d.due) - now : 1;
        const over = !d.pending && left <= 0;
        const by = fmt(p.by, { time: formatRelative(d.due, tz, now ? new Date(now) : undefined) });
        return (
          <DueRow
            key={d.id}
            text={d.pending ? d.label : `${d.label}: ${by}`}
            left={!d.pending && now > 0 && !over ? formatLeft(left) : undefined}
            note={d.pending ? p.afterCall : over ? p.overdue : undefined}
            overdue={over}
            pending={d.pending}
          />
        );
      })}
    </ul>
  );
}
