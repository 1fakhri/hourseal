"use client";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";
import { CaseFrame } from "./CaseFrame";
import { ProgressRail } from "./ProgressRail";

type Step = keyof typeof t.caseHome.comingNext.titles;

/** Placeholder for a step screen that is not built yet: the case shell, the rail and a way back. */
export function ComingNext({ id, step }: { id: string; step: Step }) {
  const m = t.caseHome.comingNext;
  return (
    <CaseFrame id={id}>
      {(c) => (
        <>
          <ProgressRail caseId={c.id} status={c.status} />
          <Panel className="flex flex-col items-start gap-3">
            <p className="text-small font-medium text-accent-ink">{m.title}</p>
            <h1>{m.titles[step]}</h1>
            <p className="text-ink-secondary">{m.body}</p>
            <ButtonLink href={`/case/${c.id}`} variant="secondary" className="mt-2">
              <ArrowLeft size={20} aria-hidden="true" />
              {m.back}
            </ButtonLink>
          </Panel>
        </>
      )}
    </CaseFrame>
  );
}
