import Link from "next/link";
import { fmt, t } from "@/i18n";
import { fmtNodes } from "@/components/review/Beats";
import type { LocalCase } from "@/lib/store/db";
import { DemoRibbon } from "@/components/shell/DemoRibbon";
import { MarkSlot } from "./EvidenceRail";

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

export type StepState = "done" | "now" | "todo";
/**
 * Each step's state, the one rule for the step tabs and the rail's checklist (R6 review I2). `here`: the screen's own
 * step (-1 on the case home). The screen's own step is "now" and never done; a step is done once the case has moved past
 * it, or the screen is past it (the Seal screen ticks Report), or the case is sealed. On the case home the step the case
 * is at is "now" (the step to do next).
 */
export function stepStates(status: LocalCase["status"], here: number): StepState[] {
  const reached = stepIndex(status);
  const allDone = status === "sealed";
  const next = here < 0 && !allDone ? reached : -1;
  return STEPS.map((_, i) => (i === here ? "now" : i < reached || i < here || allDone ? "done" : i === next ? "now" : "todo"));
}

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
 * The subbar under the case header (handoff "Step tabs and demo line", taste-6 ruling 3), inside the sticky header so it
 * shows on every in-case screen however far the page scrolls (taste-7 ruling 13). Under 1080 px one line:
 * "Demo case. **Check**, step 2 of 4". From 1080: the four steps as plain links (Evidence, Check, Report, Seal; a done
 * step has a check and a hidden ", done"; the current one is ink 600 with a 2 px brand underline) and, on the right,
 * "Demo case. Nothing is filed."
 * `at`: the step screen this is on (UI gate 2, m15): the current step is the screen's own, never one the case has moved
 * on to. Without `at` (the case home) no step is current: the home is not a step. The step the case is at is marked
 * "next" instead, by a small dot beside its label (taste-8 ruling 13) ("**Evidence** is next, step 1 of 4" on a phone); a sealed case has every step done.
 */
export function StepBar({ c, at }: { c: Pick<LocalCase, "id" | "status" | "isDemo">; at?: StepPath }) {
  const reached = stepIndex(c.status);
  const allDone = c.status === "sealed";
  const here = at ? STEPS.findIndex((s) => s.path === at) : -1;
  const current = here;
  const states = stepStates(c.status, here);
  // the case home: the step to do next (none once sealed)
  const next = here < 0 && !allDone ? reached : -1;
  const name = (i: number) => labels.steps[STEPS[i].status];
  const of = (i: number) => fmt(labels.compactLead, { n: i + 1, total: STEPS.length });
  return (
    <div className="hs-wrap subbar">
      {c.isDemo && <DemoRibbon />}
      <nav className="steps" aria-label={t.caseHome.rail.nav}>
        <p className="steps-line">
          {current >= 0 ? (
            fmtNodes(labels.compactAt, { step: <b>{name(current)}</b>, of: of(current).toLowerCase() })
          ) : next >= 0 ? (
            fmtNodes(labels.compactNext, { step: <b>{name(next)}</b>, of: of(next).toLowerCase() })
          ) : (
            labels.allDone
          )}
        </p>
        {/* under 1080: the seal beside the steps, in the same states as the rail's (taste-9 ruling 3) */}
        <MarkSlot />
        <ol aria-label={labels.label}>
          {STEPS.map((step, i) => {
            const isCurrent = i === current;
            const isNext = i === next;
            const done = states[i] === "done";
            const open = !isCurrent && (done || i <= reached);
            const body = (
              <>
                {done && <Tick />}
                {isCurrent && <span className="sr-only">{of(i)}, </span>}
                {name(i)}
                {isNext && <span className="steps-next" aria-hidden="true" />}
                <span className="sr-only">, {done ? labels.done : isCurrent ? labels.current : isNext ? labels.next : labels.upcoming}</span>
              </>
            );
            return (
              <li key={step.status} aria-current={isCurrent ? "step" : undefined} data-next={isNext || undefined}>
                {open ? <Link href={`/case/${c.id}/${step.path}`}>{body}</Link> : <span>{body}</span>}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
