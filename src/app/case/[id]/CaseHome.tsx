"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowSquareOut,
  Check,
  CheckCircle,
  Hourglass,
  Phone,
  ShieldCheck,
} from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import { caseDeadlines, timeLeft } from "@/lib/case/due";
import { sincePaid } from "@/lib/case/format";
import { caseTitle } from "@/lib/case/title";
import type { LocalCase } from "@/lib/store/db";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { ProgressRail, STEPS, stepIndex } from "@/components/case/ProgressRail";
import { DueRow } from "@/components/case/DueRow";
import { useNow } from "@/components/case/hooks";
import { useCaseData } from "@/components/case/step";
import { Button } from "@/ui/Button";
import { ButtonAnchor, ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";

const h = t.caseHome;

export function CaseHome({ id }: { id: string }) {
  return <CaseFrame id={id}>{(c, update) => <Home c={c} update={update} />}</CaseFrame>;
}

function Home({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const needsCall = c.country === "in" && !c.calledAt;
  const d = useCaseData(c.id);
  // what's at stake once the details are extracted ("₹49,999 sent by UPI")
  const title = d.state === "ready" ? caseTitle(d.data.fields, c.country) : null;
  const now = useNow(60_000);
  const since = c.scamAt && now ? sincePaid(c.scamAt, new Date(now)) : null;
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="text-small font-medium text-accent-ink">{h.country[c.country]}</p>
        <h1>{title ?? h.title}</h1>
        <p className="text-small text-ink-secondary">{fmt(h.opened, { time: formatCaseTime(c.openedAt, c.tz, true) })}</p>
        {since && <p className="mt-2 font-medium text-ink">{fmt(h.sincePaid, { since })}</p>}
      </div>

      {c.country === "in" ? <CallPanel c={c} update={update} /> : <IascPanel c={c} />}

      <section aria-labelledby="progress-title" className="flex flex-col gap-4">
        <h2 id="progress-title" className="sr-only">
          {h.rail.label}
        </h2>
        <ProgressRail caseId={c.id} status={c.status} />
      </section>

      <NextStep c={c} primary={!needsCall} />

      {c.country === "in" && <DueList c={c} />}

      <Details c={c} />
    </>
  );
}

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

  if (c.calledAt) {
    const rest = { ...c };
    delete rest.calledAt;
    return (
      <div
        ref={doneRef}
        tabIndex={-1}
        role="status"
        className="flex items-start gap-3 rounded-panel border border-line bg-surface p-4 outline-none md:p-5"
      >
        <CheckCircle size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-ok" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="font-medium text-ink">{fmt(h.call1930.called, { time: formatCaseTime(c.calledAt, c.tz) })}</p>
          <p className="text-small text-ink-secondary">{h.call1930.calledNext[c.status]}</p>
          {saveError && (
            <p role="alert" className="text-small font-medium text-mismatch">
              {h.saveError}
            </p>
          )}
        </div>
        <Button variant="ghost" className="-my-1 -mr-2 shrink-0 px-3" disabled={busy} onClick={() => save(rest, "call")}>
          {h.call1930.undo}
        </Button>
      </div>
    );
  }

  return (
    <section aria-labelledby="call-title" className="flex flex-col gap-5 rounded-panel border border-accent bg-accent-wash p-5 md:p-6">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-on">
          <Phone size={24} aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 id="call-title">{h.call1930.title}</h2>
          <p className="text-ink-secondary">{h.call1930.body}</p>
        </div>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <ButtonAnchor ref={callRef} href="tel:1930" size="lg" className="w-full sm:flex-1">
          <Phone size={20} aria-hidden="true" />
          <span>
            {h.call1930.cta.split("{number}")[0]}
            <span className="mono">1930</span>
            {h.call1930.cta.split("{number}")[1]}
          </span>
        </ButtonAnchor>
        <Button variant="secondary" size="lg" className="w-full sm:flex-1" disabled={busy} onClick={() => save({ ...c, calledAt: new Date().toISOString() }, "done")}>
          <Check size={20} aria-hidden="true" />
          {h.call1930.done}
        </Button>
      </div>
      <p className="text-small text-ink-secondary">{h.call1930.doneNote}</p>
      {saveError && (
        <p role="alert" className="text-small font-medium text-mismatch">
          {h.saveError}
        </p>
      )}
    </section>
  );
}

function IascPanel({ c }: { c: LocalCase }) {
  const now = useNow(60_000);
  const [item] = caseDeadlines(c, new Date(now || Date.parse(c.openedAt)));
  const left = Date.parse(item.due) - (now || Date.parse(c.openedAt));
  return (
    <section aria-labelledby="iasc-title" className="flex flex-col gap-5 rounded-panel border border-accent bg-accent-wash p-5 md:p-6">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-on">
          <ShieldCheck size={24} aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 id="iasc-title">{h.iasc.title}</h2>
          <p className="text-ink-secondary">{h.iasc.body}</p>
        </div>
      </div>
      {now > 0 && (
        <p className="inline-flex items-center gap-2 self-start rounded-full bg-surface px-3 py-1.5 text-small font-medium text-ink">
          <Hourglass size={20} aria-hidden="true" className="text-accent-ink" />
          {left > 0 ? fmt(h.iascLeft, { left: timeLeft(left) }) : h.iascOver}
        </p>
      )}
      <ButtonAnchor
        href="https://iasc.ojk.go.id"
        target="_blank"
        rel="noopener noreferrer"
        variant="secondary"
        size="lg"
        className="w-full sm:w-auto sm:self-start"
      >
        {h.iasc.cta}
        <ArrowSquareOut size={20} aria-hidden="true" />
        <span className="sr-only">({h.iasc.external})</span>
      </ButtonAnchor>
    </section>
  );
}

function NextStep({ c, primary }: { c: LocalCase; primary: boolean }) {
  const i = stepIndex(c.status);
  const step = STEPS[i];
  const copy = h.next[step.status];
  return (
    <Panel className="flex flex-col gap-4">
      <section aria-labelledby="next-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-small font-medium text-accent-ink">
            {h.next.label} · {i + 1}/{STEPS.length}
          </p>
          <h2 id="next-title">{copy.heading}</h2>
          <p className="text-ink-secondary">{copy.body}</p>
        </div>
        <ButtonLink
          href={`/case/${c.id}/${step.path}`}
          variant={primary ? "primary" : "secondary"}
          size="lg"
          className="w-full sm:w-auto sm:self-start"
        >
          {copy.cta}
          <ArrowRight size={20} aria-hidden="true" />
        </ButtonLink>
      </section>
    </Panel>
  );
}

function DueList({ c }: { c: LocalCase }) {
  const now = useNow(60_000);
  if (!now) return null;
  const items = caseDeadlines(c, new Date(now));
  return (
    <section aria-labelledby="due-title" className="flex flex-col gap-3">
      <h2 id="due-title" className="text-[17px] leading-[26px]">
        {h.due.title}
      </h2>
      <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
        {items.map((d) => (
          <DueRow key={d.id} text={d.text} left={d.left} note={d.note} overdue={d.overdue} pending={d.pending} />
        ))}
      </ul>
    </section>
  );
}

function Details({ c }: { c: LocalCase }) {
  const d = h.details;
  const rows: Array<[string, string]> = [
    [d.role, c.role === "victim" ? d.roleVictim : d.roleFamily],
    [d.paid, c.scamAt ? formatCaseTime(c.scamAt, c.tz, true) + (c.scamAtSource === "receipt" ? d.paidFromReceipt : "") : d.paidUnknown],
    [d.tz, t.start.tz.short[c.tz] ?? c.tz],
  ];
  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <h2 id="details-title" className="text-[17px] leading-[26px]">
        {d.title}
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-small">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-secondary">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
