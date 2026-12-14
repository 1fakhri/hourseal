import Link from "next/link";
import { t } from "@/i18n";
import { fmtNodes } from "@/components/review/Beats";
import { CHECK_SUBS, STEPS, stepIndex, stepStates, type CheckSub, type StepPath } from "@/lib/case/steps";
import type { LocalCase } from "@/lib/store/db";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";

const labels = t.caseHome.rail;
const name = (i: number) => labels.steps[STEPS[i].status];

/** The screen's own step (-1 on the case home) and the step to do next (the case home only; none once sealed). */
function position(c: Pick<LocalCase, "status">, at?: StepPath) {
  const here = at ? STEPS.findIndex((s) => s.path === at) : -1;
  const next = here < 0 && c.status !== "sealed" ? stepIndex(c.status) : -1;
  return { here, next };
}

/**
 * The step rail (design-direction-v3 §4): "Your case" back to the case home, then the four steps on one hairline. The
 * screen's own step carries `aria-current="step"` and a 2 px petrol bar; a done step has a check, and so does the
 * screen's own step once the case is past it (Seal on a sealed case, as sealed.html). The case home is not a
 * step: no step is current there, and the step to do next says "Next". On Check its three questions show under it
 * (`subs`, `sub`: the open one). A sample case ends with the note that nothing is filed.
 */
export function StepRail({
  c,
  at,
  sub,
  subs = CHECK_SUBS,
}: {
  c: Pick<LocalCase, "id" | "status" | "isDemo">;
  at?: StepPath;
  sub?: CheckSub;
  /** the case's own Check pages (checkPages): two when nothing disagrees */
  subs?: readonly CheckSub[];
}) {
  const { here, next } = position(c, at);
  const reached = stepIndex(c.status);
  const states = stepStates(c.status, here);
  return (
    <nav className="rail" aria-label={labels.nav}>
      <Link className="rail-home" href={`/case/${c.id}`}>
        <Icon name="left" size={16} />
        {t.shell.yourCase}
      </Link>
      <ol className="rail-steps" aria-label={labels.label}>
        {STEPS.map((step, i) => {
          const isHere = i === here;
          const done = states[i] === "done";
          // the screen's own step once the case is past it (the Seal screen of a sealed case): current, and checked
          const checked = done || (isHere && (i < reached || c.status === "sealed"));
          const open = isHere || done || i <= reached;
          const body = (
            <>
              <span>
                {name(i)}
                {i === next && <span className="sub">{t.shell.next}</span>}
              </span>
              {checked && <Icon name="check" size={16} label={labels.done} />}
            </>
          );
          return (
            <li key={step.status} className={cn(isHere && "now", done && "done")}>
              {open ? (
                <Link href={`/case/${c.id}/${step.path}`} aria-current={isHere ? "step" : undefined}>
                  {body}
                </Link>
              ) : (
                <span className="step">{body}</span>
              )}
              {isHere && step.path === "review" && (
                <ol className="rail-subs">
                  {subs.map((s) => (
                    <li key={s} aria-current={s === sub ? "step" : undefined}>
                      {t.shell.checkSubs[s]}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ol>
      {c.isDemo && (
        <p className="rail-note" role="note" aria-label={t.shell.railNote}>
          {t.shell.railNote}
        </p>
      )}
    </nav>
  );
}

/**
 * The phone's step line under the top bar: "Check, step 2 of 4" and four 16 px bars (done ink-3, the screen's own step
 * petrol). On the case home: "Evidence is next, step 1 of 4", or "All 4 steps done".
 */
export function MobileStep({ c, at }: { c: Pick<LocalCase, "status">; at?: StepPath }) {
  const { here, next } = position(c, at);
  const states = stepStates(c.status, here);
  const step = (i: number) => <b>{name(i)}</b>;
  const line =
    here >= 0
      ? fmtNodes(t.shell.stepOf, { step: step(here), n: here + 1, total: STEPS.length })
      : next >= 0
        ? fmtNodes(t.shell.nextOf, { step: step(next), n: next + 1, total: STEPS.length })
        : labels.allDone;
  return (
    // the rail's own landmark name: only one of the two shows at a width
    <nav className="mstep" aria-label={labels.nav}>
      <span>{line}</span>
      <span className="bar" aria-hidden="true">
        {STEPS.map((s, i) => (
          <i key={s.status} className={cn(i === here ? "n" : states[i] === "done" && "d")} />
        ))}
      </span>
    </nav>
  );
}
