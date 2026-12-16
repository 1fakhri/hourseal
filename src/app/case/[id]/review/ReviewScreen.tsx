"use client";
// The Check step as one question per page (V3 Task 5, ruling R6): what doesn't match (only when the receipt and the
// chat disagree), the numbers, then who you paid. The page is in the URL (?q=mismatch|numbers|who) so the browser's
// Back works; every answer stays in the one ReviewState whichever page shows. The action bar carries Back, "Question n
// of N" and the page's one primary. The story and the chronology are read at the report step, where they are used.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { fmt, t } from "@/i18n";
import type { ScamType } from "@/lib/ai/schema";
import { answeredOnCheck, caseFileRows } from "@/lib/case/caseFile";
import { extractionCurrent, orderedReceipts, type CaseData } from "@/lib/case/data";
import type { CheckSub } from "@/lib/case/steps";
import type { ReviewField } from "@/lib/review/buildFields";
import {
  applyEdit,
  buildBeats,
  checkPages,
  chooseMismatch,
  chooseAmount,
  choosePayment,
  chooseSuspect,
  clearMismatch,
  confirmNumbers,
  confirmSuggested,
  typeMismatch,
  waitReason,
  type Beats,
  type MismatchItem,
} from "@/lib/review/beats";
import { overrideFor, stableKey } from "@/lib/review/model";
import { finishCheck } from "@/lib/review/checkFinish";
import type { LocalCase } from "@/lib/store/db";
import { ActionBar } from "@/components/case/ActionBar";
import { CaseAside, CaseBar, CaseCheckRail } from "@/components/case/CaseChrome";
import { fadeUp, useMain } from "@/components/app/AppShell";
import { CaseFile } from "@/components/case/CaseFile";
import { CaseFrame, type CaseUpdate, useCaseId } from "@/components/case/CaseFrame";
import { useImageUrls, type SourceRef } from "@/components/case/SourcePane";
import { DataError, Notice, leadBold, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import type { BeatCtx } from "@/components/review/Beats";
import { MismatchBody, type BarSlot } from "@/components/review/MismatchBeat";
import { NumbersBody } from "@/components/review/NumbersBeat";
import { SuspectsBody } from "@/components/review/SuspectsBeat";
import { parseInput } from "@/components/review/FieldEdit";
import { SourceSheet } from "@/components/review/Sources";
import { useReviewInputs, useReviewState } from "@/components/review/useReview";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { Icon } from "@/ui/Icon";

const r = t.review;

/** This step's page (page.tsx): the case from the URL, on the client (useCaseId). */
export function ReviewRoute() {
  return <ReviewScreen id={useCaseId()} />;
}

export function ReviewScreen({ id }: { id: string }) {
  return <CaseFrame id={id}>{(c, update) => <Review c={c} update={update} />}</CaseFrame>;
}

function Review({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  if (d.state === "ready" && d.data.extraction) return <Loaded key={d.version} c={c} update={update} data={d.data} />;
  return (
    <>
      {/* the page's H1 while there is no question to show (each question page has its own) */}
      <StepHeader title={r.title} lead={null} />
      {d.state === "loading" && <ReviewSkeleton />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
      {d.state === "ready" && (
        <div className="max-w-[640px]">
          <StepEmpty title={r.empty.title} body={r.empty.body} href={`/case/${c.id}/evidence`} cta={r.empty.cta} />
        </div>
      )}
    </>
  );
}

/** Shaped like a question page. */
function ReviewSkeleton() {
  return (
    <div role="status" aria-label={r.loading} className="flex flex-col gap-4">
      <span className="gh-skeleton h-8 w-80 max-w-full rounded-[2px]" />
      <span className="gh-skeleton h-[320px] rounded-[2px]" />
      <span className="gh-skeleton h-16 rounded-[2px]" />
      <span className="gh-skeleton h-16 rounded-[2px]" />
    </div>
  );
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The page to show: the one in the URL when the case has it, else the first question still open, else the last. */
function pageOf(q: string | null, pages: CheckSub[], b: Beats): CheckSub {
  if (q && (pages as string[]).includes(q)) return q as CheckSub;
  const open = b.gate.kind === "suspects" ? "who" : b.gate.kind;
  return open && pages.includes(open) ? open : pages[pages.length - 1];
}

/** Our key in `history.state` (Next keeps its own keys beside it). */
const ENTRY = "hsCheck";
type Entry = { q: CheckSub; from: CheckSub | null };
function entryOf(state: unknown): Entry | null {
  const e = state && typeof state === "object" ? (state as Record<string, unknown>)[ENTRY] : null;
  return e && typeof e === "object" && "q" in e ? (e as Entry) : null;
}

function Loaded({ c, update, data }: { c: LocalCase; update: CaseUpdate; data: CaseData }) {
  const router = useRouter();
  const params = useSearchParams();
  const inputs = useReviewInputs(c, data)!;
  const { state, commit, saveError, setSaveError } = useReviewState(c.id, data.review, inputs);
  const [sheet, setSheet] = useState<SourceRef | null>(null);
  const [going, setGoing] = useState(false);

  const beats = useMemo(() => buildBeats(inputs, state), [inputs, state]);
  const pages = useMemo(() => checkPages(beats), [beats]);
  const page = pageOf(params.get("q"), pages, beats);
  const at = pages.indexOf(page);
  const receipts = useMemo(() => orderedReceipts(data).filter((s) => !s.failed), [data]);
  const messages = useMemo(() => data.chat?.messages ?? [], [data.chat]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const names = useMemo(() => new Map(data.files.map((f) => [f.id, f.name])), [data.files]);
  const urls = useImageUrls(data.files);
  const stale = !extractionCurrent(data);
  const x = data.extraction!.result;

  /** Another page: a history entry, so the browser's Back returns (the native History API: Next keeps this screen
   *  mounted and useSearchParams follows). Each entry of ours carries its page and the page it was opened from
   *  (`history.state`, beside Next's own keys), so the action bar's Back reads the real current entry, whatever the
   *  browser's Back and Forward did. `replace`: in place of the current entry. */
  const go = (to: CheckSub, replace = false) => {
    const q = new URLSearchParams(window.location.search);
    q.set("q", to);
    const from: CheckSub | null = replace ? (entryOf(window.history.state)?.from ?? null) : page;
    const entry = { [ENTRY]: { q: to, from } };
    if (replace) window.history.replaceState(entry, "", `?${q.toString()}`);
    else window.history.pushState(entry, "", `?${q.toString()}`);
  };
  /** Back: the previous question. When the entry behind this one is that question (we opened this page from it), the
   *  browser's Back, so history stays one line; else the previous question in place of this entry. */
  const goBack = (to: CheckSub) => {
    const e = entryOf(window.history.state);
    if (e?.q === page && e.from === to) window.history.back();
    else go(to, true);
  };
  // the entry the screen opened on names its page (a bare /review, or a stale ?q=), so a Back to it lands on that
  // page and not on whatever the gate opens later
  const named = useRef(false);
  useEffect(() => {
    if (named.current) return;
    named.current = true;
    if (params.get("q") !== page || entryOf(window.history.state)?.q !== page) go(page, true);
    // once, for the entry the screen opened on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // after a page change (never on the first render): the top of the page, the content faded up as on a step change,
  // focus on its heading
  // (the page last shown, not a first-render flag: the router keeps this screen and re-runs its effects when it shows it
  // again, which is no page change)
  const main = useMain();
  const shown = useRef<CheckSub | null>(null);
  useEffect(() => {
    const from = shown.current;
    shown.current = page;
    if (from === null || from === page) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    fadeUp(main?.current ?? null);
    const h1 = (main?.current ?? document).querySelector<HTMLElement>("h1");
    if (h1) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  }, [page, main]);

  const edit = (f: ReviewField, raw: string): string | null => {
    const [value, err] = parseInput(f, raw, c.country, c.tz);
    if (err !== null) return err;
    const o = overrideFor(f, value, beats.view);
    if (!o) return null;
    if (o.t === "scamType") o.value = value as ScamType;
    void commit(applyEdit(state, o, stableKey(f, beats.view)));
    return null;
  };

  // an answered difference answered again (Back): its old answer is cleared first
  const fresh = (m: MismatchItem) => (m.chosen ? clearMismatch(state, m) : state);
  // "Neither is right": the typed value replaces that side and is chosen in the same step
  const typeIn = (m: MismatchItem, raw: string): string | null => {
    const [value, err] = parseInput(m.field, raw, c.country, c.tz);
    if (err !== null) return err;
    const o = overrideFor(m.field, value, beats.view);
    if (!o) return null;
    void commit(typeMismatch(fresh(m), o, m));
    return null;
  };

  const ctx: BeatCtx = { country: c.country, tz: c.tz, byId, victim: data.chat?.victim ?? "", family: c.role === "family", receipts, urls, names, see: setSheet, edit };

  /** To the report (V3 final fix F2). The answers are saved first, with the click's own confirmation of the numbers in
   *  when the numbers page is the last (`confirm`); the report opens only when every question is answered, read from
   *  those answers whichever page is last, else the first question still open. */
  async function next(confirm = false) {
    const out = finishCheck(inputs, state, { confirm });
    setGoing(true);
    if (!(await commit(out.state))) return setGoing(false);
    if (out.to !== "report") {
      setGoing(false);
      if (out.to !== page) go(out.to);
      return;
    }
    try {
      if (c.status === "review" || c.status === "evidence") await update({ ...c, status: "report" });
      router.push(`/case/${c.id}/report`);
      setGoing(false); // the router may keep this screen for Back
    } catch {
      setSaveError(true);
      setGoing(false);
    }
  }

  const nextPage = pages[at + 1];
  const back = at > 0 ? { label: t.shell.back, onClick: () => goBack(pages[at - 1]) } : { label: t.shell.back, href: `/case/${c.id}/evidence` };
  const bar: BarSlot = (primary, prev) => (
    <CaseBar>
      <ActionBar back={prev ? { label: t.shell.back, onClick: prev } : back} count={fmt(t.shell.question, { n: at + 1, total: pages.length })} primary={primary} />
    </CaseBar>
  );

  const dropped = (x.droppedFields ?? []).map((k) => fmt(r.droppedField, { field: (t.evidence.aiSees.receiptKeys[k] ?? k).toLowerCase() }));
  const flagged = beats.view.fields.some((f) => f.status !== "ok" && f.value.trim());
  const droppedText = dropped.length ? fmt(r.dropped, { fields: dropped.join(r.droppedOr) }) : null;
  // the AI fallback and what stayed on the phone: said on the numbers page, where the values it qualifies are listed
  const notice = (
    <>
      {beats.rules ? (
        <p data-tone="check" className="ck-note">
          <Icon name="alert" className="shrink-0" />
          <span>
            {leadBold(flagged ? r.rulesFlagged : r.rules)}
            {droppedText && <> {droppedText}</>}
          </span>
        </p>
      ) : (
        droppedText && <Notice tone="info">{droppedText}</Notice>
      )}
      {/* more victim payments than the rules protect: never dropped silently */}
      {beats.over && <Notice tone="check">{r.overCap}</Notice>}
    </>
  );
  const why = waitReason(beats);
  // the case file reads the live answers (the amount turns from red to what the user chose)
  const live = useMemo(() => ({ ...data, fields: beats.view.fields }), [data, beats.view.fields]);

  return (
    <div className="flex flex-col gap-6">
      <CaseCheckRail sub={page} subs={pages} />
      {stale && (
        <Notice
          tone="check"
          action={
            <ButtonLink href={`/case/${c.id}/evidence`} variant="line" className="shrink-0">
              {r.staleCta}
            </ButtonLink>
          }
        >
          {r.stale}
        </Notice>
      )}

      {page === "mismatch" && (
        <section data-beat="mismatch" data-state={beats.done.mismatch ? "done" : "open"}>
          <MismatchBody
            items={beats.mismatches}
            ctx={ctx}
            onChoose={(m, use) => void commit(chooseMismatch(fresh(m), m, use))}
            onType={typeIn}
            onDone={() => nextPage && go(nextPage)}
            bar={bar}
            draw={!reduced()}
          />
        </section>
      )}

      {page === "numbers" && (
        <section data-beat="numbers" data-state={beats.done.numbers ? "done" : "open"}>
          <NumbersBody
            rows={beats.numbers}
            mismatches={beats.mismatches}
            allFromReceipt={beats.allFromReceipt}
            done={beats.done.numbers}
            ctx={ctx}
            onPay={(row, choice) => void commit(choosePayment(state, row, choice))}
            onAmount={(row, amount) => void commit(chooseAmount(state, row, amount))}
            // the last page (no one to ask about): the click's confirmation goes with the answers next() saves
            onConfirm={() => nextPage && void commit(confirmNumbers(state, beats))}
            onMismatch={pages.includes("mismatch") ? () => go("mismatch") : undefined}
            // the last page: the numbers confirmed, then the report (or the first question still open)
            onDone={() => (nextPage ? go(nextPage) : void next(true))}
            bar={bar}
            notice={notice}
          />
        </section>
      )}

      {page === "who" && (
        <section data-beat="suspects" data-state={beats.done.suspects ? "done" : "open"}>
          <SuspectsBody
            rows={beats.suspects}
            paid={beats.paid}
            ctx={ctx}
            onChoose={(row, choice) => void commit(chooseSuspect(state, row, choice))}
            onConfirmRest={() => void commit(confirmSuggested(state, beats))}
            onChooseMany={(rows, choice) => void commit(rows.reduce((s, row) => chooseSuspect(s, row, choice), state))}
          />
          {/* a waiting primary says what it waits for */}
          {why && (
            <p id="gate-why" className="small mt-4" aria-live="polite">
              {why}
            </p>
          )}
        </section>
      )}

      {saveError && (
        <Notice tone="mismatch" alert>
          {t.step.saveError}
        </Notice>
      )}

      {page === "who" &&
        bar(
          <Button disabled={!beats.ready} loading={going} aria-describedby={why ? "gate-why" : undefined} onClick={() => void next()}>
            {r.primary}
          </Button>,
        )}

      <CaseAside>
        <CaseFile title={t.shell.caseFile.title} note={t.shell.caseFile.note} rows={caseFileRows(c, live, "check", answeredOnCheck(beats))} />
      </CaseAside>

      <SourceSheet open={!!sheet} onOpenChange={(v) => !v && setSheet(null)} title={sheet?.label ?? ""} sref={sheet} messages={messages} receipts={receipts} urls={urls} tz={c.tz} />
    </div>
  );
}
