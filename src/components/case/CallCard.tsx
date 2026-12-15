"use client";
import { useState } from "react";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import type { LocalCase } from "@/lib/store/db";
import { Button } from "@/ui/Button";
import { ButtonAnchor } from "@/ui/ButtonLink";
import { CopyButton } from "@/ui/CopyButton";
import { cn } from "@/ui/cn";
import { Icon } from "@/ui/Icon";
import type { CaseUpdate } from "./CaseFrame";
import { SampleCall } from "./step";

const p = t.report.call;

/**
 * The 1930 script (v3 `.script`): the numbered lines on rules, a line the script can't fill yet marked with what to do.
 * Identifiers stay in the sentence's own face: a script is read out loud. `head`: the sheet's own heading, for the Sealed
 * page's document stack (the report's block head says it there).
 */
export function CallScript({ card, head = true }: { card: NonNullable<RenderedPlaybook["callCard"]>; head?: boolean }) {
  const list = (
    <ol className="script">
      {card.lines.map((l, i) => (
        <li key={i} data-missing={l.missing || undefined}>
          <span>{l.text}</span>
          {l.missing && (
            <span className="script-note">
              <Icon name="alert" size={16} />
              {p.missing}
            </span>
          )}
          {l.note && <span className="script-note">{l.note}</span>}
        </li>
      ))}
    </ol>
  );
  if (!head) return list;
  return (
    <div className="sheet-body">
      <p className="sheet-h">{p.sheet}</p>
      {list}
    </div>
  );
}

/**
 * India, Step 1 of the report (report-in.html): "Say this to the 1930 operator" with Copy the script in its head, the
 * lines, then "Write down the acknowledgement number." The call itself is a secondary here: Seal is the action bar's one
 * primary from 721 px (ruling R5), and on a phone the bar holds "Call 1930" until the call is logged, so the in-page call
 * button is hidden there. "I've called 1930" follows; once the call is logged it says when, and offers the call again.
 */
export function CallCard({
  card,
  c,
  update,
  step,
}: {
  card: NonNullable<RenderedPlaybook["callCard"]>;
  c: LocalCase;
  update: CaseUpdate;
  /** the block's number on the report ("Step 1") */
  step?: number;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const called = !!c.calledAt;
  const script = card.lines.map((l) => l.text).join("\n");
  return (
    <section id="call" aria-labelledby="call-card-title" data-called={called || undefined} className="hs-block">
      <div className="block-head">
        <div>
          {step !== undefined && <p className="label">{fmt(t.report.stepN, { n: step })}</p>}
          <h2 id="call-card-title" className="app-h2">
            {p.sheet}
          </h2>
        </div>
        <CopyButton text={script} label={p.copy} what={p.what} />
      </div>
      <CallScript card={card} head={false} />
      <p className="small block-foot">{p.sheetFoot}</p>
      {called && (
        <p role="status" className="call-done">
          <Icon name="check" />
          {fmt(p.called, { time: formatCaseTime(c.calledAt!, c.tz) })}
        </p>
      )}
      {/* on a phone the report's bar holds the call and says it is a sample, so this line steps aside with the button */}
      {!called && <SampleCall c={c} className="max-md:hidden" />}
      <div className="block-acts">
        <ButtonAnchor href="tel:1930" variant="line" size="sm" className={cn(!called && "max-md:hidden")}>
          <Icon name="phone" size={16} />
          {fmt(p.cta, { number: card.number })}
        </ButtonAnchor>
        {!called && (
          <Button
            variant="text"
            disabled={busy}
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
        <p role="alert" className="field-error">
          {t.step.saveError}
        </p>
      )}
    </section>
  );
}
