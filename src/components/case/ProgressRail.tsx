import Link from "next/link";
import { Check } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import type { LocalCase } from "@/lib/store/db";
import { cn } from "@/ui/cn";

export const STEPS = [
  { status: "evidence", path: "evidence" },
  { status: "review", path: "review" },
  { status: "report", path: "report" },
  { status: "sealed", path: "pack" },
] as const satisfies ReadonlyArray<{ status: LocalCase["status"]; path: string }>;

/** Index of the current step; a sealed case has every step done. */
export function stepIndex(status: LocalCase["status"]) {
  return STEPS.findIndex((s) => s.status === status);
}

/**
 * Evidence → Check → Report → Seal. Done steps show a tick and link back; the current step links forward;
 * later steps are plain text. The fill grows with transform: scaleX.
 */
export function ProgressRail({ caseId, status, sealing = false }: { caseId: string; status: LocalCase["status"]; sealing?: boolean }) {
  // on the pack screen the seal is under way: Seal is the current step, not Report
  const current = sealing && status === "report" ? STEPS.length - 1 : stepIndex(status);
  const allDone = status === "sealed";
  const fill = allDone ? 1 : current / (STEPS.length - 1);
  const labels = t.caseHome.rail;

  return (
    <div className="relative">
      {/* track and fill, between the first and the last circle centres */}
      <span aria-hidden="true" className="absolute left-[12.5%] right-[12.5%] top-5 h-0.5 rounded-full bg-line" />
      <span
        aria-hidden="true"
        className="gh-rail-fill absolute left-[12.5%] right-[12.5%] top-5 h-0.5 rounded-full bg-accent"
        style={{ transform: `scaleX(${fill})` }}
      />
      <ol aria-label={labels.label} className="relative grid grid-cols-4">
        {STEPS.map((step, i) => {
          const done = i < current || allDone;
          const isCurrent = i === current && !allDone;
          const name = labels.steps[step.status];
          const state = done ? labels.done : isCurrent ? labels.current : labels.upcoming;
          const body = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "relative grid size-10 place-items-center rounded-full border-2 text-small font-semibold",
                  done && "border-accent bg-accent text-accent-on",
                  isCurrent && "border-accent-ink bg-surface text-accent-ink",
                  !done && !isCurrent && "border-line-strong bg-surface text-ink-secondary",
                )}
              >
                {done ? <Check size={20} weight="bold" aria-hidden="true" /> : <span className="mono">{i + 1}</span>}
              </span>
              <span className={cn("text-small", done || isCurrent ? "font-medium text-ink" : "text-ink-secondary")}>
                {name}
              </span>
              <span className="sr-only">, {state}</span>
            </>
          );
          const cls = "flex min-h-12 flex-col items-center gap-2 rounded-control px-1 text-center";
          return (
            <li key={step.status} className="relative flex justify-center">
              {done || isCurrent ? (
                <Link
                  href={`/case/${caseId}/${step.path}`}
                  aria-current={isCurrent ? "step" : undefined}
                  className={cn(cls, "transition-colors duration-150 hover:bg-subtle/60")}
                >
                  {body}
                </Link>
              ) : (
                <span className={cls}>{body}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
