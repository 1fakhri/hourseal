"use client";
import { useState } from "react";
import { Check, CheckCircle, Phone, Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";
import { Button } from "@/ui/Button";
import { ButtonAnchor } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";
import { CopyButton, MonoNumbers } from "./FormSteps";
import type { CaseUpdate } from "./CaseFrame";

const p = t.report.call;

/**
 * India: the 1930 call card, first on the report. Big and calm: "Say this first", the lines to read out with the
 * amount, time, UTR and the scammer's UPI filled in, and a tap-to-call link. Missing lines are marked.
 */
export function CallCard({ card, c, update }: { card: NonNullable<RenderedPlaybook["callCard"]>; c: LocalCase; update: CaseUpdate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const called = !!c.calledAt;
  const script = card.lines.map((l) => l.text).join("\n");
  return (
    <section aria-labelledby="call-card-title" className={cn("flex flex-col gap-5 rounded-panel border p-5 md:p-6", called ? "border-line bg-surface" : "border-accent bg-accent-wash")}>
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-on">
          <Phone size={24} aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-small font-medium text-accent-ink">{p.eyebrow}</p>
          <h2 id="call-card-title" className="text-[24px] leading-[30px]">
            {p.title}
          </h2>
          <p className="text-ink-secondary">{p.body}</p>
        </div>
      </div>
      <ol className="flex flex-col gap-2">
        {card.lines.map((l, i) => (
          <li key={i} className={cn("flex items-start gap-3 rounded-control border px-4 py-3", l.missing ? "border-check/40 bg-check-wash" : "border-line bg-surface")}>
            <span aria-hidden="true" className="tabular-nums mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-subtle text-caption font-semibold text-ink-secondary">
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-[17px] leading-7 text-ink [overflow-wrap:anywhere] sm:text-[19px]">
                <MonoNumbers text={l.text} />
              </span>
              {l.missing && (
                <span className="flex items-center gap-1.5 text-small font-medium text-check">
                  <Question size={16} aria-hidden="true" />
                  {p.missing}
                </span>
              )}
              {l.note && <span className="text-small text-ink-secondary">{l.note}</span>}
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {/* secondary on the report whether or not the call is logged: Seal is the report's one filled primary (the case home owns the filled "Call 1930") */}
        <ButtonAnchor href="tel:1930" size="lg" variant="secondary" className="w-full sm:w-auto">
          <Phone size={20} aria-hidden="true" />
          {fmt(p.cta, { number: card.number })}
        </ButtonAnchor>
        <CopyButton value={script} label={p.copy} className="min-h-14 justify-center">
          {p.copy}
        </CopyButton>
        {!called && (
          <Button
            variant="secondary"
            size="lg"
            disabled={busy}
            className="w-full sm:w-auto"
            onClick={async () => {
              setBusy(true);
              setError(false);
              try {
                await update({ ...c, calledAt: new Date().toISOString() });
              } catch {
                setError(true);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check size={20} aria-hidden="true" />
            {p.calledCta}
          </Button>
        )}
      </div>
      {called && (
        <p role="status" className="flex items-center gap-2 text-small text-ink">
          <CheckCircle size={20} aria-hidden="true" className="shrink-0 text-ok" />
          {fmt(p.called, { time: formatCaseTime(c.calledAt!, c.tz) })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-small font-medium text-mismatch">
          {t.step.saveError}
        </p>
      )}
    </section>
  );
}
