"use client";
// The Check step as three beats (F4): the mismatch decision, the numbers from the receipt, and who you paid.
// One beat is open at a time; a finished beat folds to one line and the next one opens. The story and the
// chronology are read at the report step, where they are used.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ScamType } from "@/lib/ai/schema";
import { extractionCurrent, orderedReceipts, type CaseData } from "@/lib/case/data";
import type { ReviewField } from "@/lib/review/buildFields";
import {
  applyEdit,
  buildBeats,
  chooseMismatch,
  chooseAmount,
  choosePayment,
  chooseSuspect,
  clearMismatch,
  confirmNumbers,
  confirmSuggested,
  typeMismatch,
  undoNumbers,
  waitReason,
  type BeatId,
  type Beats,
  type MismatchItem,
} from "@/lib/review/beats";
import { overrideFor, stableKey, type ReviewState } from "@/lib/review/model";
import { saveFields } from "@/lib/review/store";
import { saveJson, type LocalCase } from "@/lib/store/db";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { EvidenceRail } from "@/components/case/EvidenceRail";
import { useImageUrls, type SourceRef } from "@/components/case/SourcePane";
import { DataError, Notice, leadBold, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { BeatShell, DoneLine, type BeatCtx } from "@/components/review/Beats";
import { MismatchBody, Resolved } from "@/components/review/MismatchBeat";
import { NumbersBody } from "@/components/review/NumbersBeat";
import { SuspectsBody } from "@/components/review/SuspectsBeat";
import { parseInput } from "@/components/review/FieldEdit";
import { SourceSheet } from "@/components/review/Sources";
import { useReviewInputs, useReviewState } from "@/components/review/useReview";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { ButtonLink } from "@/ui/ButtonLink";

const r = t.review;

export function ReviewScreen({ id }: { id: string }) {
  return <CaseFrame id={id} wide>{(c, update) => <Review c={c} update={update} />}</CaseFrame>;
}

function Review({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  return (
    <>
      {/* from 1080, while a question is open, its heading is the page's headline: this H1 stays for the outline but is
          visually hidden (globals.css .ck-head), so the stack above the evidence is the mockup's (R3 review, I2) */}
      <StepHeader c={c} at="review" title={r.title} lead={null} back={false} className="ck-head" />
      {/* the rail as on every case screen (taste-7 ruling 1); once the questions load, they draw it (below) */}
      {!(d.state === "ready" && d.data.extraction) && <EvidenceRail c={c} data={d.state === "ready" ? d.data : undefined} evidence={false} />}
      {d.state === "loading" && <ReviewSkeleton />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
      {d.state === "ready" &&
        (d.data.extraction ? (
          <Loaded key={d.version} c={c} update={update} data={d.data} />
        ) : (
          <div className="max-w-[640px]">
            <StepEmpty title={r.empty.title} body={r.empty.body} href={`/case/${c.id}/evidence`} cta={r.empty.cta} />
          </div>
        ))}
    </>
  );
}

/** Shaped like the beats. */
function ReviewSkeleton() {
  return (
    <div role="status" aria-label={r.loading} className="flex flex-col gap-4">
      <span className="gh-skeleton h-8 w-80 max-w-full rounded-[2px]" />
      <span className="gh-skeleton h-[420px] rounded-[2px]" />
      <span className="gh-skeleton h-16 rounded-[2px]" />
      <span className="gh-skeleton h-16 rounded-[2px]" />
    </div>
  );
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Loaded({ c, update, data }: { c: LocalCase; update: CaseUpdate; data: CaseData }) {
  const router = useRouter();
  const inputs = useReviewInputs(c, data)!;
  const { state, commit, saveError, setSaveError } = useReviewState(c.id, data.review, inputs);
  const [manual, setManual] = useState<BeatId | null>(null);
  const [sheet, setSheet] = useState<SourceRef | null>(null);
  const [going, setGoing] = useState(false);

  const beats = useMemo(() => buildBeats(inputs, state), [inputs, state]);
  const receipts = useMemo(() => orderedReceipts(data).filter((s) => !s.failed), [data]);
  const messages = useMemo(() => data.chat?.messages ?? [], [data.chat]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const urls = useImageUrls(data.files);
  const stale = !extractionCurrent(data);
  const x = data.extraction!.result;

  // the open beat: the one the user reopened, else the first one not done
  const open: BeatId | null = manual ?? beats.gate.kind;

  /** Saves the answers; when the open beat is finished, the next one opens and comes into view. */
  function act(next: ReviewState) {
    const after = buildBeats(inputs, next);
    const was = open;
    void commit(next);
    if (was && after.done[was]) {
      setManual(null);
      const to = after.gate.kind;
      if (to && to !== was)
        requestAnimationFrame(() => document.getElementById(`beat-${to}`)?.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }));
    }
  }

  const edit = (f: ReviewField, raw: string): string | null => {
    const [value, err] = parseInput(f, raw, c.country, c.tz);
    if (err !== null) return err;
    const o = overrideFor(f, value, beats.view);
    if (!o) return null;
    if (o.t === "scamType") o.value = value as ScamType;
    act(applyEdit(state, o, stableKey(f, beats.view)));
    return null;
  };

  // "Neither is right": the typed value replaces that side and is chosen in the same step
  const typeIn = (m: MismatchItem, raw: string): string | null => {
    const [value, err] = parseInput(m.field, raw, c.country, c.tz);
    if (err !== null) return err;
    const o = overrideFor(m.field, value, beats.view);
    if (!o) return null;
    act(typeMismatch(state, o, m));
    return null;
  };

  const ctx: BeatCtx = { country: c.country, tz: c.tz, byId, victim: data.chat?.victim ?? "", family: c.role === "family", receipts, urls, see: setSheet, edit };
  const stateOf = (id: BeatId) => (open === id ? "open" : beats.done[id] ? "done" : "upcoming");
  const nOf = (id: BeatId) => beats.steps.findIndex((s) => s.id === id) + 1;

  async function next() {
    setGoing(true);
    try {
      await saveFields(c.id, beats.view.fields);
      await saveJson(c.id, "review", state);
      if (c.status === "review" || c.status === "evidence") await update({ ...c, status: "report" });
      router.push(`/case/${c.id}/report`);
      setGoing(false); // the router may keep this screen for Back
    } catch {
      setSaveError(true);
      setGoing(false);
    }
  }

  const dropped = (x.droppedFields ?? []).map((k) => fmt(r.droppedField, { field: (t.evidence.aiSees.receiptKeys[k] ?? k).toLowerCase() }));
  const flagged = beats.view.fields.some((f) => f.status !== "ok" && f.value.trim());
  const nNumbers = beats.numbers.filter((x) => x.field.value.trim()).length;
  const droppedText = dropped.length ? fmt(r.dropped, { fields: dropped.join(r.droppedOr) }) : null;
  const yes = beats.suspects.filter((s) => s.choice === "scammer").length;
  const no = beats.suspects.filter((s) => s.choice === "not").length;

  return (
    <div className="flex flex-col gap-6">
      {/* the rail on Check holds only the seal, building as the steps finish (taste-8 rulings 1 and 2): the questions set
          the receipt and the chat out large themselves, so the rail never repeats them (R4 review I2) */}
      <EvidenceRail c={c} data={data} evidence={false} />
      {stale && (
        <Notice
          tone="check"
          action={
            <ButtonLink href={`/case/${c.id}/evidence`} variant="secondary" className="shrink-0">
              {r.staleCta}
            </ButtonLink>
          }
        >
          {r.stale}
        </Notice>
      )}
      {/* one banner: the AI fallback and what stayed on the phone */}
      {beats.rules ? (
        // one line, no rule of its own: it qualifies what follows, it isn't a question (R3 review, I2)
        <p data-tone="check" className="ck-note">
          <Question size={20} aria-hidden="true" className="mt-[2px] shrink-0 text-needs" />
          <span>
            {leadBold(flagged ? r.rulesFlagged : r.rules)}
            {droppedText && <> {droppedText}</>}
          </span>
        </p>
      ) : (
        droppedText && <Notice tone="info">{droppedText}</Notice>
      )}

      {/* more victim payments than the rules protect (S2b item 4): never dropped silently */}
      {beats.over && <Notice tone="check">{r.overCap}</Notice>}

      {/* the beats, one after another on rules (no cards): a finished beat is one line, the open one its question */}
      <div className="beats flex flex-col border-b border-line">
        {beats.mismatches.length > 0 && (
          <BeatShell
            id="mismatch"
            n={nOf("mismatch")}
            total={beats.steps.length}
            title={beats.mismatches.length > 1 ? fmt(r.mismatch.titleMany, { n: beats.mismatches.length }) : r.mismatch.title}
            state={stateOf("mismatch")}
            onOpen={() => setManual("mismatch")}
            summary={
              <div className="flex flex-col gap-1">
                {beats.mismatches.map((m) => (
                  <DoneLine plain key={m.key}>
                    <Resolved m={m} ctx={ctx} />
                  </DoneLine>
                ))}
              </div>
            }
          >
            <MismatchBody
              items={beats.mismatches}
              ctx={ctx}
              onChoose={(m, use) => act(chooseMismatch(state, m, use))}
              onClear={(m) => {
                setManual("mismatch");
                void commit(clearMismatch(state, m));
              }}
              onType={typeIn}
            />
          </BeatShell>
        )}

        {beats.numbers.length > 0 && (
          <BeatShell
            id="numbers"
            n={nOf("numbers")}
            total={beats.steps.length}
            title={r.numbers.title}
            state={stateOf("numbers")}
            onOpen={() => setManual("numbers")}
            keepSummary={!open}
            summary={<DoneLine plain>{nNumbers === 1 ? r.numbers.summaryOne : fmt(r.numbers.summary, { n: nNumbers })}</DoneLine>}
          >
            <NumbersBody
              rows={beats.numbers}
              gaps={beats.mismatches.filter((m) => m.differs)}
              allFromReceipt={beats.allFromReceipt}
              done={beats.done.numbers}
              ctx={ctx}
              onPay={(row, choice) => act(choosePayment(state, row, choice))}
              onAmount={(row, amount) => act(chooseAmount(state, row, amount))}
              onConfirm={() => act(confirmNumbers(state, beats))}
              onUndo={() => {
                setManual("numbers");
                void commit(undoNumbers(state, beats));
              }}
            />
          </BeatShell>
        )}

        {beats.suspects.length > 0 && (
          <BeatShell
            id="suspects"
            n={nOf("suspects")}
            total={beats.steps.length}
            title={r.suspects.title}
            state={stateOf("suspects")}
            onOpen={() => setManual("suspects")}
            keepSummary={!open}
            summary={<DoneLine plain>{no ? fmt(r.suspects.summary, { yes, no }) : fmt(r.suspects.summaryAll, { yes })}</DoneLine>}
          >
            <SuspectsBody rows={beats.suspects} paid={beats.paid} ctx={ctx} onChoose={(row, choice) => act(chooseSuspect(state, row, choice))} onConfirmRest={() => act(confirmSuggested(state, beats))}
              onChooseMany={(rows, choice) => act(rows.reduce((s, row) => chooseSuspect(s, row, choice), state))}
            />
          </BeatShell>
        )}
      </div>

      {saveError && (
        <Notice tone="mismatch" alert>
          {t.step.saveError}
        </Notice>
      )}

      <Primary beats={beats} going={going} onNext={next} />

      <SourceSheet open={!!sheet} onOpenChange={(v) => !v && setSheet(null)} title={sheet?.label ?? ""} sref={sheet} messages={messages} receipts={receipts} urls={urls} tz={c.tz} />
    </div>
  );
}

/**
 * The one primary action. Sticky at the bottom only once it can be used (UI gate 2 ruling: sticky only when
 * actionable): until every beat is done it stays in the page flow, disabled, with its wait reason, and never covers
 * the beats.
 */
function Primary({ beats, going, onNext }: { beats: Beats; going: boolean; onNext: () => void }) {
  const why = waitReason(beats);
  return (
    // until every beat is done the open beat's own button is the screen's one primary (taste-7 ruling 6): this one
    // waits out of sight, its reason kept for the record
    <div
      {...(beats.ready ? { "data-sticky-bar": true } : {})}
      data-ready={beats.ready}
      // hidden only while an open beat's own button is the primary: with no beat open and the fields not yet done, the
      // disabled primary and its reason show (R4 review I4: never a screen with no action and no reason)
      hidden={!beats.ready && beats.gate.kind !== null}
      className={cn(
        "mt-2 flex flex-col gap-1 lg:items-start",
        beats.ready && "sticky bottom-0 z-10 -mx-5 border-t border-line bg-ground/95 px-5 py-3 backdrop-blur lg:mx-0 lg:px-0",
      )}
    >
      <Button size="lg" disabled={!beats.ready} loading={going} aria-describedby={why ? "gate-why" : undefined} onClick={onNext} className="w-full lg:w-auto">
        {r.primary}
      </Button>
      {/* a waiting primary says what it waits for (taste-6 ruling 7) */}
      {why && (
        <p id="gate-why" className="btn-hint" aria-live="polite">
          {why}
        </p>
      )}
    </div>
  );
}
