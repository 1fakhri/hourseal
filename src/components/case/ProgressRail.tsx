import Link from "next/link";
import { Check } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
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

export type StepPath = (typeof STEPS)[number]["path"];

/**
 * Evidence → Check → Report → Seal. Done steps show a tick and link back; the current step links forward;
 * later steps are plain text. The fill grows with transform: scaleX.
 * `at`: the step screen this rail is on (UI gate 2, m15): the current step is the screen's own, never one the case
 * has moved on to (on Check after confirming, Check stays current and Report is a step the user can open).
 * `compact`: on phones the rail is one line, "Step 2 of 4 · Check" (B2); from md up the full rail.
 */
export function ProgressRail({ caseId, status, at, compact = false }: { caseId: string; status: LocalCase["status"]; at?: StepPath; compact?: boolean }) {
  const reached = stepIndex(status);
  const allDone = status === "sealed";
  const here = at ? STEPS.findIndex((s) => s.path === at) : -1;
  const current = here >= 0 ? here : reached;
  const fill = allDone ? 1 : Math.max(current, reached) / (STEPS.length - 1);
  const labels = t.caseHome.rail;

  const rail = (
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
          const isCurrent = i === current && !(allDone && here < 0);
          const done = !isCurrent && (i < reached || i < current || allDone);
          // a step the case has reached is always one tap away
          const open = done || isCurrent || i <= reached;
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
                {done ? <Check size={20} weight="bold" aria-hidden="true" /> : <span className="tabular-nums">{i + 1}</span>}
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
              {open ? (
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
  if (!compact) return rail;
  return (
    <>
      <p data-testid="rail-compact" className="flex items-center gap-3 text-small font-medium text-ink md:hidden">
        <span className="tabular-nums">{fmt(labels.compact, { n: current + 1, total: STEPS.length, name: labels.steps[STEPS[current].status] })}</span>
        <span aria-hidden="true" className="relative h-1 flex-1 overflow-hidden rounded-full bg-line">
          <span className="gh-rail-fill absolute inset-y-0 left-0 w-full origin-left rounded-full bg-accent" style={{ transform: `scaleX(${(current + 1) / STEPS.length})` }} />
        </span>
      </p>
      <div className="hidden md:block">{rail}</div>
    </>
  );
}
