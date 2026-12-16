"use client";
import { useEffect, useRef, useState } from "react";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import { caseFileRows } from "@/lib/case/caseFile";
import { caseDeadlines, iascFormCount } from "@/lib/case/due";
import { STEPS, stepIndex } from "@/lib/case/steps";
import { caseTitle } from "@/lib/case/title";
import type { LocalCase } from "@/lib/store/db";
import { CaseFrame, type CaseUpdate, useCaseId } from "@/components/case/CaseFrame";
import { DueRow } from "@/components/case/DueRow";
import { CaseFile } from "@/components/case/CaseFile";
import { CaseAside } from "@/components/case/CaseChrome";
import { GoldenHourDial } from "@/components/case/GoldenHourDial";
import { useNow } from "@/components/case/hooks";
import { SampleCall, useCaseData } from "@/components/case/step";
import { IascPanel } from "@/components/case/IascCard";
import { fmtNodes } from "@/ui/fmtNodes";
import { Button } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
import { Icon } from "@/ui/Icon";

const h = t.caseHome;

/** This step's page (page.tsx): the case from the URL, on the client (useCaseId). */
export function CaseHomeRoute() {
  return <CaseHome id={useCaseId()} />;
}

export function CaseHome({ id }: { id: string }) {
  return <CaseFrame id={id}>{(c, update) => <Home c={c} update={update} />}</CaseFrame>;
}

/**
 * The case home (v3 case-home.html): the label line, the H1, the golden-hour dial, the first-hour action (India: the
 * 1930 call block; Indonesia: the IASC panel in the same well), the next step and What's due. One petrol fill: the call
 * while it is still to make, else the next step.
 */
function Home({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const needsCall = c.country === "in" && !c.calledAt;
  const d = useCaseData(c.id);
  // what's at stake once the details are extracted ("₹49,999 sent by UPI")
  const title = d.state === "ready" ? caseTitle(d.data.fields, c.country, d.data.receipts) : null;
  // the IASC forms the report renders, counted from the same fields (fix round 1, Important 2); unknown until the case
  // data is ready, also when it failed to load (U3: as My cases), never guessed as one form
  const forms = c.country === "id" ? iascFormCount(d.state === "ready" ? d.data.fields : undefined, d.state === "ready") : undefined;
  return (
    <div className="home">
      <p className="label home-label">
        {h.country[c.country]}. {fmt(h.opened, { time: formatCaseTime(c.openedAt, c.tz, true) })}.
      </p>
      <h1 className="app-h1">{needsCall ? h.h1Call : (title ?? h.title)}</h1>

      <GoldenHourDial c={c} />

      {c.country === "in" ? <CallPanel c={c} update={update} /> : <IascPanel c={c} update={update} forms={forms} />}

      <NextStep c={c} primary={!needsCall} />

      <DueList c={c} forms={forms} />

      <CaseAside>
        <CaseFile title={t.shell.caseFile.homeTitle} note={c.isDemo ? t.shell.sampleTag : undefined} rows={caseFileRows(c, d.state === "ready" ? d.data : undefined, "home")} />
      </CaseAside>
    </div>
  );
}

/** India's 1930 call block (case-home.html `.call-block`): the helpline, its number, the call and "I've called 1930". */
function CallPanel({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const [saveError, setSaveError] = useState(false);
  const [busy, setBusy] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);
  const callRef = useRef<HTMLAnchorElement>(null);
  const moveFocus = useRef<"done" | "call" | null>(null);

  // after marking (or undoing) the call, the pressed button is gone: keep the keyboard user in place
  useEffect(() => {
    if (moveFocus.current === "done") doneRef.current?.focus();
    if (moveFocus.current === "call") callRef.current?.focus();
    moveFocus.current = null;
  }, [c.calledAt]);

  async function save(next: LocalCase, focus: "done" | "call") {
    setBusy(true);
    setSaveError(false);
    try {
      moveFocus.current = focus;
      await update(next);
    } catch {
      moveFocus.current = null;
      setSaveError(true);
    } finally {
      setBusy(false);
    }
  }

  const error = saveError && (
    <p role="alert" className="save-error">
      {h.saveError}
    </p>
  );

  if (c.calledAt) {
    const rest = { ...c };
    delete rest.calledAt;
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="called">
        <Icon name="check" className="text-ink" />
        <div className="flex min-w-0 flex-col gap-0.5">
          {/* the time never breaks inside ("12:26 AM"; UI gate 2, m2) */}
          <p className="text-ink">{fmtNodes(h.call1930.called, { time: <b className="num">{formatCaseTime(c.calledAt, c.tz)}</b> })}</p>
          <p className="small">{h.call1930.calledNext[c.status]}</p>
          {error}
        </div>
        <Button variant="text" className="-my-2" disabled={busy} onClick={() => save(rest, "call")}>
          {h.call1930.undo}
        </Button>
      </div>
    );
  }

  return (
    <section aria-labelledby="call-title" className="call-block">
      <div className="call-top">
        <div>
          <h2 id="call-title" className="label">
            {h.call1930.helpline}
          </h2>
          <p className="phone-num num">1930</p>
        </div>
        <p className="small">{h.call1930.note}</p>
      </div>
      {/* right over the call, so it is on screen whenever the call is */}
      <SampleCall c={c} />
      <div className="call-row">
        <ButtonAnchor ref={callRef} href="tel:1930" size="lg">
          <Icon name="phone" />
          {fmt(h.call1930.cta, { number: "1930" })}
        </ButtonAnchor>
        <Button variant="quiet" size="lg" disabled={busy} onClick={() => save({ ...c, calledAt: new Date().toISOString() }, "done")}>
          {h.call1930.done}
        </Button>
      </div>
      {error}
    </section>
  );
}

// the IASC card lives with the report's copy of it (UI gate 2, M14)
export { IascPanel };

/** "Next step, 1 of 4": the step's title and why, the way there on the right (the petrol primary once no call waits). */
function NextStep({ c, primary }: { c: LocalCase; primary: boolean }) {
  const i = stepIndex(c.status);
  const step = STEPS[i];
  const copy = h.next[step.status];
  return (
    <section aria-labelledby="next-title" className="hs-block">
      <div className="block-head">
        <h2 id="next-title" className="app-h2">
          {fmt(h.next.of, { n: i + 1, total: STEPS.length })}
        </h2>
      </div>
      <div className="next-row">
        <div>
          <p className="next-t">{copy.heading}</p>
          <p className="small">{copy.body}</p>
        </div>
        <ButtonLink href={`/case/${c.id}/${step.path}`} variant={primary ? "primary" : "line"}>
          {copy.cta}
        </ButtonLink>
      </div>
    </section>
  );
}

function DueList({ c, forms }: { c: LocalCase; forms: number | undefined }) {
  const now = useNow(60_000);
  if (!now) return null;
  const items = caseDeadlines(c, new Date(now), forms);
  return (
    <section aria-labelledby="due-title" className="hs-block">
      <h2 id="due-title" className="app-h2">
        {h.due.title}
      </h2>
      <ul className="steplist">
        {items.map((d) => (
          <DueRow key={d.id} text={d.text} left={d.left} note={d.note ?? (d.pending ? t.due.portalPendingNote : undefined)} overdue={d.overdue} pending={d.pending} />
        ))}
      </ul>
    </section>
  );
}
