import Link from "next/link";
import { fmt, t } from "@/i18n";
import type { LocalCase } from "@/lib/store/db";
import { DemoRibbon } from "@/components/shell/DemoRibbon";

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

const labels = t.caseHome.rail;

/** The Phosphor check (14 px, regular), inline so the server renders it. */
function Tick() {
  return (
    <svg viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <path d="M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z" />
    </svg>
  );
}

/**
 * The subbar under the case header (handoff "Step tabs and demo line", taste-6 ruling 3): the one location signal, a
 * quiet progress line, never tabs. Under 1080 px one line: "Demo case. Step 2 of 4: **Check**". From 1080: the four
 * steps as plain links (Evidence, Check, Report, Seal; a done step has a check and a hidden ", done"; the current one
 * is ink 600 with a 2 px brand underline) and, on the right, "Demo case. Nothing is filed."
 * `at`: the step screen this is on (UI gate 2, m15): the current step is the screen's own, never one the case has moved
 * on to. Without `at` (the case home) the current step is the one the case is at; a sealed case has every step done.
 */
export function StepBar({ c, at }: { c: Pick<LocalCase, "id" | "status" | "isDemo">; at?: StepPath }) {
  const reached = stepIndex(c.status);
  const allDone = c.status === "sealed";
  const here = at ? STEPS.findIndex((s) => s.path === at) : -1;
  const current = here >= 0 ? here : allDone ? -1 : reached;
  const name = (i: number) => labels.steps[STEPS[i].status];
  return (
    <div className="hs-wrap subbar">
      {c.isDemo && <DemoRibbon />}
      <nav className="steps" aria-label={t.caseHome.rail.nav}>
        <p className="steps-line">
          {current >= 0 ? (
            <>
              {fmt(labels.compactLead, { n: current + 1, total: STEPS.length })} <b>{name(current)}</b>
            </>
          ) : (
            labels.allDone
          )}
        </p>
        <ol aria-label={labels.label}>
          {STEPS.map((step, i) => {
            const isCurrent = i === current;
            const done = !isCurrent && (i < reached || i < current || allDone);
            const open = !isCurrent && (done || i <= reached);
            const body = (
              <>
                {done && <Tick />}
                {isCurrent && <span className="sr-only">{fmt(labels.compactLead, { n: i + 1, total: STEPS.length })} </span>}
                {name(i)}
                <span className="sr-only">, {done ? labels.done : isCurrent ? labels.current : labels.upcoming}</span>
              </>
            );
            return (
              <li key={step.status} aria-current={isCurrent ? "step" : undefined}>
                {open ? <Link href={`/case/${c.id}/${step.path}`}>{body}</Link> : <span>{body}</span>}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
