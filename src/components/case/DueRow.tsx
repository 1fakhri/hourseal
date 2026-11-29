"use client";
import { Clock, HourglassMedium, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/ui/cn";

/**
 * One deadline, the same on the case home and the report: what is due and by when, as an absolute time that only
 * counts down ("Register on the portal by 7:05 PM tomorrow · 23 h 59 m left"), with where it counts from below.
 */
export function DueRow({ text, left, note, overdue, pending }: { text: string; left?: string; note?: string; overdue: boolean; pending?: boolean }) {
  const Icon = overdue ? WarningOctagon : pending ? HourglassMedium : Clock;
  return (
    <li className={cn("flex items-start gap-3 px-4 py-3.5 md:px-5", overdue && "bg-mismatch-wash")}>
      <Icon size={20} aria-hidden="true" className={cn("mt-0.5 shrink-0", overdue ? "text-mismatch" : "text-accent-ink")} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={cn("text-small", overdue ? "font-medium text-mismatch" : "text-ink")}>
          {text}
          {left && (
            <>
              <span aria-hidden="true" className="text-ink-secondary">
                {" "}
                ·{" "}
              </span>
              <span className="sr-only">, </span>
              <span className="font-medium text-ink">{left}</span>
            </>
          )}
        </span>
        {note && <span className="text-small text-ink-secondary">{note}</span>}
      </span>
    </li>
  );
}
