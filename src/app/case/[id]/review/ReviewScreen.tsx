"use client";
import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ChatsCircle, ListChecks, WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ScamType } from "@/lib/ai/schema";
import { extractionCurrent, orderedReceipts, type CaseData } from "@/lib/case/data";
import { formatWhen } from "@/lib/case/format";
import { displayTimeline, type ReviewField } from "@/lib/review/buildFields";
import { applyReview, overrideFor, removalKey, reportGate, sameTarget, stableKey, type ReviewInputs, type ReviewState } from "@/lib/review/model";
import { saveFields } from "@/lib/review/store";
import { saveJson, type LocalCase } from "@/lib/store/db";
import { CaseFrame, type CaseUpdate } from "@/components/case/CaseFrame";
import { FieldRow, displayValue, parseInput, type FieldActions } from "@/components/case/FieldRow";
import { SourcePane, SourceView, useImageUrls, type SourceRef } from "@/components/case/SourcePane";
import { DataError, Notice, StepEmpty, StepHeader, useCaseData } from "@/components/case/step";
import { Button } from "@/ui/Button";
import { ButtonLink } from "@/ui/ButtonLink";
import { cn } from "@/ui/cn";

const r = t.review;

export function ReviewScreen({ id }: { id: string }) {
  return <CaseFrame id={id} wide>{(c, update) => <Review c={c} update={update} />}</CaseFrame>;
}

function Review({ c, update }: { c: LocalCase; update: CaseUpdate }) {
  const d = useCaseData(c.id);
  return (
    <>
      <div className="flex w-full max-w-[640px] flex-col gap-6 md:gap-8">
        <StepHeader c={c} title={r.title} lead={r.lead} />
      </div>
      {d.state === "loading" && <ReviewSkeleton />}
      {d.state === "error" && <DataError onRetry={d.retry} />}
      {d.state === "ready" &&
        (d.data.extraction ? (
          <Loaded key={d.version} c={c} update={update} data={d.data} />
        ) : (
          <div className="max-w-[640px]">
            <StepEmpty icon={<ListChecks size={24} aria-hidden="true" />} title={r.empty.title} body={r.empty.body} href={`/case/${c.id}/evidence`} cta={r.empty.cta} />
          </div>
        ))}
    </>
  );
}

/** Shaped like the field groups. */
function ReviewSkeleton() {
  return (
    <div role="status" aria-label={r.loading} className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="gh-skeleton hidden h-[480px] rounded-panel lg:block" />
      <div className="flex flex-col gap-4">
        {[0, 1, 2].map((g) => (
          <div key={g} className="flex flex-col gap-3">
            <span className="gh-skeleton h-6 w-32 rounded-full" />
            <span className="gh-skeleton h-36 rounded-panel" />
            <span className="gh-skeleton h-28 rounded-panel" />
          </div>
        ))}
      </div>
    </div>
  );
}

const PAYMENT = (f: ReviewField) => f.key.startsWith("payment.") || f.key.startsWith("victim.");
const SCAMMER = (f: ReviewField) => f.key.startsWith("suspect.");
const STORY = (f: ReviewField) => f.key === "scam.type" || f.key === "scam.narrative";

function Loaded({ c, update, data }: { c: LocalCase; update: CaseUpdate; data: CaseData }) {
  const router = useRouter();
  const x = data.extraction!;
  const [state, setState] = useState<ReviewState>(data.review);
  const [selected, setSelected] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [removedNote, setRemovedNote] = useState<{ key: string; value: string } | null>(null);
  const [going, setGoing] = useState(false);

  const receipts = useMemo(() => orderedReceipts(data).filter((s) => !s.failed && x.fileIds.includes(s.fileId)), [data, x]);
  const messages = useMemo(() => data.chat?.messages ?? [], [data.chat]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const inputs: ReviewInputs = useMemo(
    () => ({ x: x.result, receipts: receipts.map((s) => ({ fileId: s.fileId, fields: s.fields })), map: data.map, opts: { tz: c.tz, country: c.country, messages } }),
    [x, receipts, data.map, c.tz, c.country, messages],
  );
  const view = useMemo(() => applyReview(inputs, state), [inputs, state]);
  const gate = reportGate(view);
  const urls = useImageUrls(data.files);
  const stale = !extractionCurrent(data);

  async function commit(next: ReviewState) {
    setState(next);
    setSaveError(false);
    try {
      await saveJson(c.id, "review", next);
      await saveFields(c.id, applyReview(inputs, next).fields);
    } catch {
      setSaveError(true);
    }
  }

  const actions: FieldActions = {
    onConfirm: (f) => void commit({ ...state, confirmed: [...new Set([...state.confirmed, stableKey(f, view)])] }),
    onUndo: (f) => void commit({ ...state, confirmed: state.confirmed.filter((k) => k !== stableKey(f, view)) }),
    onSave: (f, raw) => {
      const [value, err] = parseInput(f, raw, c.country, c.tz);
      if (err !== null) return err;
      const o = overrideFor(f, value as string, view);
      if (!o) return null;
      if (o.t === "scamType") o.value = value as ScamType;
      void commit({
        ...state,
        overrides: [...state.overrides.filter((y) => !sameTarget(y, o)), o],
        // a changed number must be checked again
        confirmed: state.confirmed.filter((k) => k !== stableKey(f, view)),
      });
      return null;
    },
    onKeep: (f) => {
      const token = view.tokens.get(f.id);
      if (!token) return;
      void commit({ ...state, kept: [...new Set([...state.kept, token])], confirmed: [...new Set([...state.confirmed, stableKey(f, view)])] });
    },
    onRemove: (f) => {
      const key = removalKey(f, view);
      setRemovedNote({ key, value: displayValue(f, c.country, c.tz) });
      void commit({ ...state, removed: [...new Set([...state.removed, key])] });
    },
    onSelect: (f) => setSelected(f.id),
  };

  const refOf = (f: ReviewField): SourceRef => ({ id: f.id, label: f.label, source: f.source, value: f.value, display: displayValue(f, c.country, c.tz) });
  const fields = view.fields.filter((f) => f.key !== "receipt.dropped");
  const pinned = fields.filter((f) => f.status === "mismatch");
  const rest = (pred: (f: ReviewField) => boolean) => fields.filter((f) => pred(f) && f.status !== "mismatch");
  const total = view.needsConfirm.size;
  const done = view.fields.filter((f) => view.needsConfirm.has(f.id) && f.confirmed).length;
  // as displayed and as it goes in the report: tokens restored, text that looked like instructions removed
  const timeline = displayTimeline(x.result, data.map).events.map((ev, i) => ({ ...ev, i }));
  const chronology = fields.find((f) => f.key === "scam.timeline");
  const firstSelected = view.fields.find((f) => f.id === selected) ?? pinned[0] ?? fields[0];
  const timelineRef = selected?.startsWith("timeline:") ? timeline[Number(selected.slice(9))] : undefined;
  const paneRef: SourceRef | null = timelineRef
    ? { id: selected!, label: `${r.groups.timeline} · ${formatWhen(timelineRef.at, c.tz)}`, source: sourceOfIds(timelineRef.sourceIds) }
    : firstSelected
      ? refOf(firstSelected)
      : null;
  const sourceProps = { messages, receipts, urls, tz: c.tz };

  const row = (f: ReviewField, isPinned = false) => (
    <FieldRow
      key={f.id}
      f={f}
      country={c.country}
      tz={c.tz}
      messages={byId}
      needsConfirm={view.needsConfirm.has(f.id)}
      needsReview={view.needsReview.has(f.id)}
      edited={view.edited.has(f.id)}
      selected={paneRef?.id === f.id}
      actions={actions}
      source={<SourceView r={refOf(f)} {...sourceProps} />}
      pinned={isPinned}
      removable={f.key.startsWith("suspect.")}
    />
  );

  const payments = rest(PAYMENT);
  const payGroups = new Map<number | "victim", ReviewField[]>();
  for (const f of payments) {
    const k = f.key.startsWith("victim.") ? "victim" : (f.payIdx ?? 0);
    payGroups.set(k, [...(payGroups.get(k) ?? []), f]);
  }
  const numbered = [...payGroups.keys()].filter((k) => k !== "victim");
  const groups: Array<{ id: keyof typeof r.groups; body: ReactNode; count: number }> = [
    {
      id: "payment",
      count: payments.length,
      body: [...payGroups.entries()].map(([k, fs]) => (
        <div key={String(k)} className="flex flex-col gap-3">
          {k !== "victim" && numbered.length > 1 && <h4 className="text-small font-semibold text-ink-secondary">{fmt(r.transfer, { n: numbered.indexOf(k) + 1 })}</h4>}
          {fs.map((f) => row(f))}
        </div>
      )),
    },
    { id: "scammer", count: rest(SCAMMER).length, body: rest(SCAMMER).map((f) => row(f)) },
    {
      id: "timeline",
      count: timeline.length,
      body: (
        <>
          <ol className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
            {timeline.map((ev) => (
              <TimelineRow key={ev.i} ev={ev} role={c.role} tz={c.tz} selected={selected === `timeline:${ev.i}`} onSelect={() => setSelected(`timeline:${ev.i}`)} source={<SourceView r={{ id: `timeline:${ev.i}`, label: "", source: sourceOfIds(ev.sourceIds) }} {...sourceProps} />} />
            ))}
          </ol>
          {chronology && chronology.status !== "mismatch" && row(chronology)}
        </>
      ),
    },
    { id: "story", count: rest(STORY).length, body: rest(STORY).map((f) => row(f)) },
  ];

  // while the receipt and the chat disagree on an amount, the chat-based story and timeline say so
  const unresolvedAmount = view.fields.find((f) => f.key === "payment.amount" && f.status === "mismatch" && !f.confirmed && f.source.kind === "receipt");
  const amountNote = unresolvedAmount ? fmt(r.amountNote, { amount: displayValue(unresolvedAmount, c.country, c.tz) }) : null;

  async function next() {
    setGoing(true);
    try {
      await saveFields(c.id, view.fields);
      await saveJson(c.id, "review", state);
      if (c.status === "review" || c.status === "evidence") await update({ ...c, status: "report" });
      router.push(`/case/${c.id}/report`);
      setGoing(false); // the router may keep this screen for Back
    } catch {
      setSaveError(true);
      setGoing(false);
    }
  }

  const numbersLeft = gate.unconfirmed - gate.toRead;
  const gateText =
    numbersLeft > 0
      ? numbersLeft === 1
        ? r.gate.number
        : fmt(r.gate.numbers, { n: numbersLeft })
      : gate.toRead > 0
        ? gate.toRead === 1
          ? r.gate.readOne
          : r.gate.read
      : gate.undecided === 1
        ? r.gate.decideOne
        : fmt(r.gate.decide, { n: gate.undecided });

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="sticky top-24 hidden max-h-[calc(100vh-7rem)] overflow-y-auto lg:block">
        <SourcePane r={paneRef} {...sourceProps} />
      </div>

      <div className="flex min-w-0 flex-col gap-6">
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
        {x.result.provider === "rules" && (
          <Notice tone="check">
            <span className="font-medium">{r.rules}</span>
          </Notice>
        )}
        {!!x.result.droppedFields?.length && (
          <Notice tone="info">
            <p>{r.dropped}</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {x.result.droppedFields.map((k) => (
                <li key={k} className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-surface px-2.5 py-0.5 text-caption font-medium text-ink">
                  {t.evidence.aiSees.receiptKeys[k] ?? k}
                  <span className="text-info">· {r.droppedChip}</span>
                </li>
              ))}
            </ul>
          </Notice>
        )}

        <div className="flex flex-col gap-2" aria-live="polite">
          <p className="text-small font-medium text-ink">{fmt(r.progress, { done, total })}</p>
          <span aria-hidden="true" className="relative h-1.5 overflow-hidden rounded-full bg-line">
            <span className="gh-rail-fill absolute inset-0 rounded-full bg-accent" style={{ transform: `scaleX(${total ? done / total : 1})` }} />
          </span>
        </div>

        {pinned.length > 0 && (
          <section aria-labelledby="attention-title" className="gh-fill flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="attention-title" className="flex items-center gap-2">
                <WarningOctagon size={24} aria-hidden="true" className="text-mismatch" />
                {r.attention}
              </h2>
              <p className="text-small text-ink-secondary">{r.attentionLead}</p>
            </div>
            {pinned.map((f) => row(f, true))}
          </section>
        )}

        {groups
          .filter((g) => g.count > 0)
          .map((g, i) => (
            <section key={g.id} aria-labelledby={`group-${g.id}`} className="gh-fill flex flex-col gap-3" style={{ animationDelay: `${(i + 1) * 70}ms` }}>
              <div className="flex flex-col gap-1">
                <h2 id={`group-${g.id}`}>{r.groups[g.id]}</h2>
                <p className="text-small text-ink-secondary">{r.groupLead[g.id]}</p>
              </div>
              {(g.id === "timeline" || g.id === "story") && amountNote && <Notice tone="check">{amountNote}</Notice>}
              {g.body}
              {g.id === "scammer" && removedNote && (
                <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-secondary">
                  {fmt(r.needsReview.removed, { value: removedNote.value })}
                  <Button
                    variant="ghost"
                    className="px-3"
                    onClick={() => {
                      const key = removedNote.key;
                      setRemovedNote(null);
                      void commit({ ...state, removed: state.removed.filter((k) => k !== key) });
                    }}
                  >
                    {r.needsReview.undo}
                  </Button>
                </p>
              )}
            </section>
          ))}

        {saveError && (
          <Notice tone="mismatch" alert>
            {t.step.saveError}
          </Notice>
        )}

        <div className="sticky bottom-0 z-10 -mx-5 flex flex-col gap-2 border-t border-line bg-paper/95 px-5 py-4 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
          <Button size="lg" disabled={!gate.ready} loading={going} aria-describedby={gate.ready ? undefined : "gate-why"} onClick={next} className="w-full sm:w-auto sm:self-start">
            {r.primary}
            <ArrowRight size={20} aria-hidden="true" />
          </Button>
          {!gate.ready && (
            <p id="gate-why" className="text-small text-ink-secondary">
              {gateText}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function sourceOfIds(ids: string[]): SourceRef["source"] {
  const id = ids.find((i) => /^m\d+$/.test(i));
  return id ? { kind: "chat", messageId: id } : { kind: "user" };
}

function TimelineRow({
  ev,
  role,
  tz,
  selected,
  onSelect,
  source,
}: {
  ev: { at: string; actor: string; summary: string; i: number };
  role: LocalCase["role"];
  tz: string;
  selected: boolean;
  onSelect: () => void;
  source: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const actor = ev.actor === "victim" ? (role === "victim" ? r.actor.victim : r.actor.family) : (r.actor[ev.actor as keyof typeof r.actor] ?? r.actor.other);
  return (
    <li className={cn("flex flex-col gap-1.5 px-4 py-3.5 md:px-5", selected && "lg:bg-accent-wash")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="mono text-caption text-ink-secondary">{formatWhen(ev.at, tz)}</span>
        <span className={cn("rounded-full px-2 py-0.5 text-caption font-medium", ev.actor === "scammer" ? "bg-mismatch-wash text-mismatch" : "bg-subtle text-ink-secondary")}>{actor}</span>
      </div>
      <p className="text-small text-ink">{ev.summary}</p>
      <div className="flex flex-wrap gap-2">
        <span className="hidden lg:contents">
          <Button variant="ghost" className="-ml-3 px-3" aria-pressed={selected} onClick={onSelect}>
            <ChatsCircle size={20} aria-hidden="true" />
            {r.viewSource}
          </Button>
        </span>
        <Button variant="ghost" className="-ml-3 px-3 lg:hidden" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ChatsCircle size={20} aria-hidden="true" />
          {open ? r.hideSource : r.showSource}
        </Button>
      </div>
      {open && <div className="border-t border-line pt-3 lg:hidden">{source}</div>}
    </li>
  );
}
