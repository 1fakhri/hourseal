"use client";
import { t } from "@/i18n";
import { StepList } from "./step";

const k = t.pack;

/** Hashing · Contacting the timestamp authority · Sealed, with the one-line explanation of the authority. */
export function SealProgress({ step, failed }: { step: number; failed?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <StepList label={k.progressLabel} steps={k.steps} current={step} failed={failed} states={{ done: t.evidence.extract.done, current: t.evidence.extract.current, upcoming: t.evidence.extract.upcoming }} />
      <p className="border-t border-line pt-4 text-small text-ink-secondary">{k.explainer}</p>
    </div>
  );
}
