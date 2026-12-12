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

/**
 * The 1930 script as a sheet of paper: "Say this to the 1930 operator" (`head`: false where the section's own heading
 * says it), the numbered lines, a missing line marked.
 */
export function CallScript({ card, head = true }: { card: NonNullable<RenderedPlaybook["callCard"]>; head?: boolean }) {
  return (
    <>
      <div className="sheet-body">
        {head && <p className="sheet-h">{p.sheet}</p>}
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
 * India, first on the report: the call script itself (taste-9 ruling 6: the full call block, "Call 1930 now" and why,
 * is on the case home and the Sealed page only). Its heading is the script's ("Say this to the 1930 operator") with the
 * call inline beside it, then the lines on paper with the amount, time, UTR and the scammer's UPI filled in, and Copy.
 * On a phone, before the call is logged, the sticky bar holds "Call 1930" (it appears once, R3 review M5), so the header
 * keeps no buttons there and "I've called 1930" follows the script. Once the call is logged it says when.
 */
export function CallCard({ card, c, update }: { card: NonNullable<RenderedPlaybook["callCard"]>; c: LocalCase; update: CaseUpdate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const called = !!c.calledAt;
  const script = card.lines.map((l) => l.text).join("\n");
  const calledButton = (className: string) => (
    <Button
      variant="ghost"
      size="lg"
      disabled={busy}
      className={className}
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
  );
  return (
    <section aria-labelledby="call-card-title" data-called={called || undefined} className="flex flex-col gap-4">
      <div className="call-head">
        <h2 id="call-card-title">{p.sheet}</h2>
        {/* the call has one rank everywhere (taste-7 ruling 6): the filled primary until it is logged, then a secondary
            way to call again */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <ButtonAnchor href="tel:1930" variant={called ? "secondary" : "primary"} className={cn(!called && "max-md:hidden")}>
            <Phone size={20} aria-hidden="true" />
            {fmt(p.cta, { number: card.number })}
          </ButtonAnchor>
          {!called && calledButton("max-md:hidden")}
        </div>
      </div>
      {/* a save error under the button that raised it: the header's from 768, the one under the script below (R5 M6) */}
      {error && (
        <p role="alert" className="text-small font-medium text-red max-md:hidden">
          {t.step.saveError}
        </p>
      )}
      {called && (
        <p role="status" className="flex items-start gap-2 text-ink">
          <CheckCircle size={22} aria-hidden="true" className="mt-px shrink-0 text-ok" />
          {fmt(p.called, { time: formatCaseTime(c.calledAt!, c.tz) })}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Paper role="document" aria-label={p.sheet}>
          <CallScript card={card} head={false} />
          <PaperFoot note={p.sheetFoot} />
        </Paper>
        <div className="flex flex-wrap items-center gap-x-5">
          <CopyButton text={script} label={p.copy} what={p.what} />
          {!called && calledButton("md:hidden")}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-small font-medium text-red md:hidden">
          {t.step.saveError}
        </p>
      )}
    </section>
  );
}
