"use client";
import { useState } from "react";
import { CheckCircle, Phone, Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";
import { Paper, PaperFoot } from "@/components/artefacts/Paper";
import { Button } from "@/ui/Button";
import { ButtonAnchor } from "@/ui/ButtonLink";
import { CopyButton } from "@/ui/CopyButton";
import { cn } from "@/ui/cn";
import type { CaseUpdate } from "./CaseFrame";

const p = t.report.call;

/** The 1930 script as a sheet of paper: "Say this to the 1930 operator", the numbered lines, a missing line marked. */
export function CallScript({ card }: { card: NonNullable<RenderedPlaybook["callCard"]> }) {
  return (
    <>
      <div className="sheet-body">
        <p className="sheet-h">{p.sheet}</p>
        <ol className="say">
          {card.lines.map((l, i) => (
            <li key={i} data-missing={l.missing || undefined}>
              {/* identifiers stay in the sentence's own face: a script is read out loud (handoff "Mono") */}
              <span>{l.text}</span>
              {l.missing && (
                <span className="flex items-center gap-1.5 text-small font-medium text-needs">
                  <Question size={16} aria-hidden="true" />
                  {p.missing}
                </span>
              )}
              {l.note && <span className="text-small text-ink-2">{l.note}</span>}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

/**
 * India: the 1930 call, first on the report. "Call 1930 now", why, the tap-to-call link, then the lines to read out on
 * paper with the amount, time, UTR and the scammer's UPI filled in, and Copy. Once the call is logged it says when.
 */
export function CallCard({ card, c, update }: { card: NonNullable<RenderedPlaybook["callCard"]>; c: LocalCase; update: CaseUpdate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const called = !!c.calledAt;
  const script = card.lines.map((l) => l.text).join("\n");
  return (
    <section aria-labelledby="call-card-title" data-called={called || undefined} className="flex flex-col gap-5">
      <div className="flex flex-col">
        <h2 id="call-card-title">{called ? p.titleCalled : p.title}</h2>
        {called ? (
          <p role="status" className="lead flex items-start gap-2 text-ink">
            <CheckCircle size={22} aria-hidden="true" className="mt-[3px] shrink-0 text-ok" />
            {fmt(p.called, { time: formatCaseTime(c.calledAt!, c.tz) })}
          </p>
        ) : (
          <p className="lead text-ink-2">{p.body}</p>
        )}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {/* the call has one rank everywhere (taste-7 ruling 6): the filled primary until it is logged (Seal waits as a
            secondary meanwhile), then a secondary way to call again. On a phone, before the call is logged, the sticky
            bar holds "Call 1930": it appears once (R3 review, M5) */}
        <ButtonAnchor href="tel:1930" size="lg" variant={called ? "secondary" : "primary"} className={cn("w-full sm:w-auto", !called && "max-md:hidden")}>
          <Phone size={20} aria-hidden="true" />
          {fmt(p.cta, { number: card.number })}
        </ButtonAnchor>
        {!called && (
          <Button
            variant="ghost"
            size="lg"
            disabled={busy}
            className="self-start sm:self-auto"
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
            {p.calledCta}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-small font-medium text-red">
          {t.step.saveError}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Paper role="document" aria-label={p.sheet}>
          <CallScript card={card} />
          <PaperFoot note={p.sheetFoot} />
        </Paper>
        <CopyButton text={script} label={p.copy} what={p.what} className="self-start" />
      </div>
    </section>
  );
}
