"use client";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowClockwise, ArrowRight, Clock, FolderOpen, Plus, Trash, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatCaseTime } from "@/lib/case/clock";
import { caseDeadlines, iascFormCount } from "@/lib/case/due";
import { caseSummary, type CaseSummary } from "@/lib/case/summary";
import type { ReceiptSlot } from "@/lib/case/data";
import type { ReviewField } from "@/lib/review/buildFields";
import { deleteCase, getJson, listCases, type LocalCase } from "@/lib/store/db";
import { useNow } from "@/components/case/hooks";
import { fmtNodes } from "@/components/review/Beats";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Panel } from "@/ui/Panel";
import { cn } from "@/ui/cn";

const m = t.cases;

type State = { state: "loading" } | { state: "error" } | { state: "ready"; cases: LocalCase[] };

export function CasesList() {
  const [s, setS] = useState<State>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<LocalCase | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const justDeleted = useRef(false);
  const now = useNow(60_000);

  useEffect(() => {
    let live = true;
    listCases().then(
      (cases) => live && setS({ state: "ready", cases }),
      () => live && setS({ state: "error" }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  async function confirmDelete() {
    if (!pending) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await deleteCase(pending.id);
      setS((x) => (x.state === "ready" ? { state: "ready", cases: x.cases.filter((c) => c.id !== pending.id) } : x));
      setNotice(m.deleted);
      justDeleted.current = true;
      setPending(null);
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  }

  const cases = s.state === "ready" ? s.cases : [];

  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 ref={headingRef} tabIndex={-1} className="outline-none">
          {m.title}
        </h1>
        <p className="text-ink-secondary">{m.lead}</p>
        <p role="status" className="text-small font-medium text-ok empty:hidden">
          {notice}
        </p>
      </div>

      {s.state === "loading" && <ListSkeleton />}

      {s.state === "error" && (
        <Panel role="alert" className="flex flex-col items-start gap-4">
          <span className="grid size-12 place-items-center rounded-full bg-mismatch-wash text-mismatch">
            <WarningOctagon size={24} aria-hidden="true" />
          </span>
          <h2>{t.caseHome.loadError.title}</h2>
          <p className="text-ink-secondary">{t.caseHome.loadError.body}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setS({ state: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            <ArrowClockwise size={20} aria-hidden="true" />
            {t.caseHome.loadError.retry}
          </Button>
        </Panel>
      )}

      {s.state === "ready" && cases.length === 0 && (
        <Panel className="flex flex-col items-start gap-4 border-dashed bg-transparent">
          <span className="grid size-12 place-items-center rounded-full bg-accent-wash text-accent-ink">
            <FolderOpen size={24} aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2>{m.empty.title}</h2>
            <p className="text-ink-secondary">{m.empty.body}</p>
          </div>
          <ButtonLink href="/start" size="lg" className="w-full sm:w-auto">
            {m.empty.cta}
            <ArrowRight size={20} aria-hidden="true" />
          </ButtonLink>
        </Panel>
      )}

      {cases.length > 0 && (
        <>
          <ul className="flex flex-col gap-4">
            {cases.map((c) => (
              <li key={c.id}>
                <CaseCard c={c} now={now} onDelete={() => setPending(c)} />
              </li>
            ))}
          </ul>
          <ButtonLink href="/start" variant="secondary" className="w-full sm:w-auto sm:self-start">
            <Plus size={20} aria-hidden="true" />
            {m.newCase}
          </ButtonLink>
        </>
      )}

      <Dialog.Root
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setPending(null);
            setDeleteFailed(false);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgba(28,25,23,0.45)]" />
          <Dialog.Content
            onCloseAutoFocus={(e) => {
              // the card that opened the dialog may be gone: land on the page heading instead
              if (justDeleted.current) {
                justDeleted.current = false;
                e.preventDefault();
                headingRef.current?.focus();
              }
            }}
            className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-[480px] flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-[var(--shadow-overlay)] outline-none sm:inset-x-6 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 md:p-6"
          >
            <Dialog.Title className="text-h2 font-semibold tracking-[-0.01em]">{m.dialog.title}</Dialog.Title>
            <Dialog.Description className="text-ink-secondary">{m.dialog.body}</Dialog.Description>
            {deleteFailed && (
              <p role="alert" className="text-small font-medium text-mismatch">
                {t.caseHome.saveError}
              </p>
            )}
            {/* "Keep it" first: on top on phones, first in the row on wider screens */}
            <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <Button variant="secondary" disabled={deleting}>
                  {m.dialog.cancel}
                </Button>
              </Dialog.Close>
              <Button variant="danger" loading={deleting} onClick={confirmDelete}>
                <Trash size={20} aria-hidden="true" />
                {m.dialog.confirm}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/** How much and to whom, read from this device (masked): the line that tells two cases apart. */
function useSummary(c: LocalCase): (CaseSummary & { iascForms?: number }) | null {
  const [s, setS] = useState<(CaseSummary & { iascForms?: number }) | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([getJson<ReviewField[]>(c.id, "fields"), getJson<ReceiptSlot[]>(c.id, "receipts")]).then(
      // the IASC form count the report renders, from the same fields (fix round 1, Important 2)
      ([fields, receipts]) => live && setS({ ...caseSummary({ country: c.country, fields, receipts }), iascForms: iascFormCount(fields) }),
      () => live && setS({}),
    );
    return () => {
      live = false;
    };
  }, [c.id, c.country]);
  return s;
}

function CaseCard({ c, now, onDelete }: { c: LocalCase; now: number; onDelete: () => void }) {
  const label = m.label[c.country];
  const summary = useSummary(c);
  const opened = formatCaseTime(c.openedAt, c.tz, true);
  const headingId = `case-${c.id}`;
  const due = now ? caseDeadlines(c, new Date(now), summary?.iascForms) : [];
  const sealed = c.status === "sealed";
  return (
    <article aria-labelledby={headingId} className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={headingId} className="text-h2">
            {label}
          </h2>
          {summary?.line && (
            // the amount in Geist with tabular figures, the masked UPI ID or account in mono (UI gate 2, m18)
            <p data-testid="case-summary" className="font-medium text-ink [overflow-wrap:anywhere]">
              {summary.amount && summary.payee
                ? fmtNodes(t.cases.summary.both, { amount: <span className="num">{summary.amount}</span>, payee: <span className="mono">{summary.payee}</span> })
                : summary.payee
                  ? fmtNodes(t.cases.summary.payee, { payee: <span className="mono">{summary.payee}</span> })
                  : <span className="num">{summary.line}</span>}
            </p>
          )}
          <p className="text-small text-ink-secondary">{fmt(m.opened, { time: opened })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.isDemo && (
            <span className="inline-flex items-center rounded-full bg-accent-wash px-3 py-1 text-small font-medium text-accent-ink">
              {m.demo}
            </span>
          )}
          <span
            className={cn(
              "inline-flex items-center rounded-full px-3 py-1 text-small font-medium",
              sealed ? "bg-ok-wash text-ok" : "bg-subtle text-ink-secondary",
            )}
          >
            {m.status[c.status]}
          </span>
        </div>
      </div>

      {!sealed && due.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-line pt-4">
          {due.map((d) => (
            <li key={d.id} className={cn("flex items-start gap-2.5 text-small", d.overdue ? "font-medium text-mismatch" : "text-ink")}>
              {d.overdue ? (
                <WarningOctagon size={20} aria-hidden="true" className="mt-px shrink-0" />
              ) : (
                <Clock size={20} aria-hidden="true" className="mt-px shrink-0 text-accent-ink" />
              )}
              <span>{d.left ? `${d.text} · ${d.left}` : d.text}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col items-center gap-1 sm:flex-row sm:justify-between sm:gap-4">
        <ButtonLink href={`/case/${c.id}`} className="w-full sm:w-auto">
          {m.open}
          <ArrowRight size={20} aria-hidden="true" />
        </ButtonLink>
        {/* deleting is rare and final: a quiet text link, never as loud as Open */}
        <button
          type="button"
          onClick={onDelete}
          aria-label={fmt(m.deleteLabel, { label, time: opened })}
          className="inline-flex min-h-12 items-center rounded-control px-3 text-small font-medium text-ink-secondary underline decoration-ink-secondary/40 underline-offset-4 transition-colors duration-150 hover:text-ink hover:decoration-ink"
        >
          {m.delete}
        </button>
      </div>
    </article>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label={m.loading} className="flex flex-col gap-4">
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 md:p-6">
          <span className="gh-skeleton h-6 w-40 rounded-control" />
          <span className="gh-skeleton h-4 w-56 rounded-full" />
          <span className="gh-skeleton h-12 w-full rounded-control sm:w-36" />
        </div>
      ))}
    </div>
  );
}
