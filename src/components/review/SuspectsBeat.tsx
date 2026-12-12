"use client";
// Beat 3, "Who did you pay?": the scammer's identifiers from the chat. Rows someone was unsure about each ask their own
// question with their own two-way choice; the rest is a short read-only list behind one group answer, and "Change one"
// gives each of those a single "Not the scammer's" toggle. Only the user's tap ever marks a row not the scammer's.
import { useId, useState } from "react";
import { Check, PencilSimple } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatClock } from "@/lib/case/format";
import type { ReviewField } from "@/lib/review/buildFields";
import type { PaidRow, SuspectChoice, SuspectRow } from "@/lib/review/beats";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { DoneLine, IconAction, StickyAnswer, labelOf, sourceRef, valueClass, type BeatCtx } from "./Beats";
import { InlineEdit, displayValue } from "./FieldEdit";
import { Breakable } from "@/components/case/Breakable";

const r = t.review;

/**
 * What a row is (UI gate 2, M2): a case number is typed as one, with the words the chat wrote it with, never
 * "Scammer's bank account"; an account the chat writes after a case word is "Account or case number" (its question
 * asks which).
 */
function labelFor(row: SuspectRow, ctx: BeatCtx): string {
  if (row.caseNumber) return fmt(r.suspects.caseNumber, { quote: row.caseNumber.quote });
  if (row.caseLike && row.field.key === "suspect.account") return r.suspects.accountOrCase;
  return labelOf(row.field, ctx.country);
}

export function SuspectsBody({
  rows,
  paid = [],
  ctx,
  onChoose,
  onConfirmRest,
  onChooseMany,
}: {
  rows: SuspectRow[];
  /** the payees the receipts show, checked in the numbers beat: shown first, read-only, as already included */
  paid?: PaidRow[];
  ctx: BeatCtx;
  onChoose: (row: SuspectRow, c: SuspectChoice) => void;
  onConfirmRest: () => void;
  /** one answer for several rows at once (the names only the AI found: "None of the others is the scammer's") */
  onChooseMany?: (rows: SuspectRow[], c: SuspectChoice) => void;
}) {
  const [changing, setChanging] = useState(false);
  // names only the AI found (S2 carry-over): two or more are one card, each name its own toggle, one answer for the
  // rest. Each name is still decided (never confirmed silently), and an undecided name never goes in a letter
  const aiNames = rows.filter((x) => x.check && x.field.key === "suspect.name" && !x.field.sides && !x.caseLike);
  const grouped = onChooseMany && aiNames.length > 1 ? new Set(aiNames.map((x) => x.key)) : new Set<string>();
  const check = rows.filter((x) => x.check && !grouped.has(x.key));
  const rest = rows.filter((x) => !x.check);
  const restOpen = rest.filter((x) => x.choice === null).length;
  const restNo = rest.filter((x) => x.choice === "not").length;
  const confirmRest = (className: string) => (
    <Button
      size="lg"
      className={className}
      onClick={() => {
        setChanging(false);
        onConfirmRest();
      }}
    >
      {r.suspects.confirmRest}
    </Button>
  );
  return (
    <div className="flex flex-col gap-6">
      {paid.length > 0 && <FromReceipts rows={paid} ctx={ctx} />}
      <p className="text-ink-2">{r.suspects.lead}</p>
      {check.length > 0 && (
        <div className="flex flex-col gap-2">
          {rest.length > 0 && <h3>{r.suspects.checkTitle}</h3>}
          <ul className="flex flex-col border-b border-line">
            {check.map((row) => (
              <SuspectLine key={row.key} row={row} ctx={ctx} onChoose={onChoose} />
            ))}
          </ul>
        </div>
      )}
      {grouped.size > 0 && onChooseMany && <AiNames rows={aiNames} ctx={ctx} onChoose={onChoose} onChooseMany={onChooseMany} />}
      {rest.length > 0 && (
        <div className="flex flex-col gap-2">
          {check.length > 0 && <h3>{r.suspects.restTitle}</h3>}
          <div>
            {/* label/value rows on rules (no frame): two columns from md (from xl while changing, where each row also
                holds its actions); an odd last row takes the whole width */}
            <ul
              data-rest-list
              className={cn(
                "grid border-b border-line [&>li]:border-t [&>li]:border-line",
                changing ? "xl:grid-cols-2 xl:gap-x-6 xl:[&>li:last-child:nth-child(odd)]:col-span-2" : "md:grid-cols-2 md:gap-x-6 md:[&>li:last-child:nth-child(odd)]:col-span-2",
              )}
            >
              {rest.map((row) =>
                changing ? <ChangeLine key={row.key} row={row} ctx={ctx} onChoose={onChoose} /> : <CompactLine key={row.key} row={row} ctx={ctx} />,
              )}
            </ul>
            {/* on phones the group answer is the sticky one below the card (U6 item 2): the footer keeps "Change one" */}
            <div className={cn("flex flex-col gap-2 pt-4 sm:flex-row sm:items-center", changing && restOpen > 0 && "max-md:hidden")}>
              {/* one exit at a time (UI gate 2, m13): while changing, the group answer also ends the change; "Done"
                  shows only once nothing is left to answer */}
              {restOpen > 0 ? (
                // the open beat's one next thing to do: the filled primary (M8)
                confirmRest("w-full max-md:hidden sm:w-auto")
              ) : (
                <DoneLine>{restNo ? fmt(r.suspects.summary, { yes: rest.length - restNo, no: restNo }) : fmt(r.suspects.summaryAll, { yes: rest.length })}</DoneLine>
              )}
              {!(changing && restOpen > 0) && (
                <Button variant="ghost" className="self-start sm:self-auto" aria-expanded={changing} onClick={() => setChanging((v) => !v)}>
                  {changing ? r.suspects.doneChanging : r.suspects.changeOne}
                </Button>
              )}
            </div>
          </div>
          {/* phones: the group answer stays on the screen while this list is (U6 item 2). A child of the list's own
              section, so it never shows over the "Check these first" cards, where it would read as their answer while
              confirming rows the user has not reached (fix round 1, I2) */}
          {restOpen > 0 && <StickyAnswer>{confirmRest("w-full max-sm:px-3")}</StickyAnswer>}
        </div>
      )}
    </div>
  );
}

/**
 * "From your receipts", "You checked these above." (U10 item 2): the scammer's accounts and UPI IDs the receipts show,
 * already confirmed in the numbers beat, so the step never reads as if it skipped them. Styled as the short list below
 * (two columns from md), with no buttons: nothing to answer here, and they are not counted among the marked ones.
 */
function FromReceipts({ rows, ctx }: { rows: PaidRow[]; ctx: BeatCtx }) {
  return (
    <section aria-labelledby="paid-title" data-paid-list className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 id="paid-title">{r.suspects.paid.title}</h3>
        <p className="text-small text-ink-2">{r.suspects.paid.lead}</p>
      </div>
      {/* information, not a choice: label/value rows on rules, nothing to press */}
      <div>
        <ul className="grid border-b border-line md:grid-cols-2 md:gap-x-6 [&>li]:border-t [&>li]:border-line md:[&>li:last-child:nth-child(odd)]:col-span-2">
          {rows.map((row) => {
            const label = labelOf(row.field, ctx.country);
            return (
              <li key={row.key} data-paid={row.key} className="flex min-w-0 flex-col py-2.5">
                <span className="lv-label">{row.bank ? fmt(r.suspects.paid.bank, { label, bank: row.bank }) : label}</span>
                <span className={cn("lv-value min-w-0", valueClass(row.field.key))}>
                  <Breakable value={displayValue(row.field, ctx.country, ctx.tz)} />
                </span>
              </li>
            );
          })}
        </ul>
        <div className="pt-3">
          <DoneLine>{r.suspects.paid.included}</DoneLine>
        </div>
      </div>
    </section>
  );
}

/** A suggested row in the short list: the value, what it is and where it was seen; the user's answer once given. */
function CompactLine({ row, ctx }: { row: SuspectRow; ctx: BeatCtx }) {
  const f = row.field;
  const not = row.choice === "not";
  return (
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} className="flex min-w-0 flex-col py-2.5">
      <span className="lv-label">
        {meta(row, ctx)}
        {not && <span className="font-medium text-ink">. {r.suspects.not}</span>}
      </span>
      <span className="flex items-center justify-between gap-2">
        <span className={cn("lv-value min-w-0", not && "text-ink-2! line-through decoration-1", valueClass(f.key))}>
          <Breakable value={displayValue(f, ctx.country, ctx.tz)} />
        </span>
        {row.choice === "scammer" && <Check size={18} weight="bold" aria-label={r.suspects.scammer} className="shrink-0 text-ok" />}
      </span>
    </li>
  );
}

/** "Change one": the same short row with a Fix and one toggle, "Not the scammer's" (pressed: it stays out of the report). */
function ChangeLine({ row, ctx, onChoose }: { row: SuspectRow; ctx: BeatCtx; onChoose: (row: SuspectRow, c: SuspectChoice) => void }) {
  const [fixing, setFixing] = useState(false);
  const f = row.field;
  const value = displayValue(f, ctx.country, ctx.tz);
  const not = row.choice === "not";
  return (
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} className="flex min-w-0 flex-col gap-2 py-1.5">
      {/* phones: the value and what it is at full width (never under an action), the two actions under them at the
          right; wider: the actions beside both lines */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
        <span className={cn("lv-value col-span-2 row-start-2 min-w-0 md:col-span-1", not && "text-ink-2! line-through decoration-1", valueClass(f.key))}>
          <Breakable value={value} />
        </span>
        <span role="group" aria-label={fmt(r.suspects.choiceLabel, { value })} className="col-span-2 row-start-3 flex shrink-0 items-center justify-end gap-1 md:col-span-1 md:col-start-2 md:row-span-2 md:row-start-1">
          {!not && !fixing && (
            <IconAction label={fmt(r.numbers.fixLabel, { label: labelFor(row, ctx) })} onClick={() => setFixing(true)}>
              <PencilSimple size={20} aria-hidden="true" />
            </IconAction>
          )}
          {/* a toggle that reads as a checkbox: the box, then the words */}
          <button
            type="button"
            aria-pressed={not}
            onClick={() => onChoose(row, not ? "scammer" : "not")}
            className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap px-2 text-small font-medium text-ink"
          >
            <span aria-hidden="true" className={cn("grid size-5 shrink-0 place-items-center rounded-[3px] border-2 border-ink", not ? "bg-ink text-white" : "bg-white")}>
              {not && <Check size={14} weight="bold" />}
            </span>
            {r.suspects.not}
          </button>
        </span>
        <span className="lv-label col-span-2 row-start-1 min-w-0 md:col-span-1">{meta(row, ctx)}</span>
      </div>
      {fixing && (
        <InlineEdit
          f={f}
          initial={value}
          country={ctx.country}
          onSave={(raw) => {
            const err = ctx.edit(f, raw);
            if (!err) setFixing(false);
            return err;
          }}
          onCancel={() => setFixing(false)}
        />
      )}
    </li>
  );
}

/** What it is and where it was seen, as one phrase ("UPI ID, seen in the chat at 9:52 PM"): never a middle-dot meta line. */
function meta(row: SuspectRow, ctx: BeatCtx): string {
  return `${labelFor(row, ctx)}, ${seenText(row.field, ctx)}`;
}

function seenText(f: ReviewField, ctx: BeatCtx): string {
  const s = f.source;
  if (s.kind === "chat") {
    const m = ctx.byId.get(s.messageId);
    return m ? fmt(r.suspects.seenChat, { time: formatClock(m.at, ctx.tz) }) : r.suspects.seenChatNoTime;
  }
  return s.kind === "receipt" ? r.suspects.seenReceipt : r.suspects.seenUser;
}

/** "Names only the AI found": one card, a toggle per name, one answer for the names not yet answered. */
function AiNames({
  rows,
  ctx,
  onChoose,
  onChooseMany,
}: {
  rows: SuspectRow[];
  ctx: BeatCtx;
  onChoose: (row: SuspectRow, c: SuspectChoice) => void;
  onChooseMany: (rows: SuspectRow[], c: SuspectChoice) => void;
}) {
  const open = rows.filter((x) => x.choice === null);
  const answered = rows.length - open.length;
  return (
    <section
      aria-labelledby="ai-names-title"
      data-ai-names={rows.length}
      className="flex flex-col gap-3 border-t border-line pt-4"
    >
      <div className="flex flex-col gap-0.5">
        <h3 id="ai-names-title">
          {r.suspects.aiNames.title}
        </h3>
        <p className="text-small text-ink">{r.suspects.aiNames.lead}</p>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {rows.map((row) => (
          // the same row template as the rows above (taste-10 ruling 3, R6 review I4): the toggle in the fixed right column
          <li key={row.key} data-suspect={row.key} data-choice={row.choice ?? "none"} className="sus-row py-2.5">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 self-center">
              <span className="text-[17px] leading-[26px] text-ink">{displayValue(row.field, ctx.country, ctx.tz)}</span>
              <span className="text-small text-ink-2">{seenText(row.field, ctx)}</span>
            </span>
            <Choice row={row} value={displayValue(row.field, ctx.country, ctx.tz)} onChoose={onChoose} />
          </li>
        ))}
      </ul>
      {open.length > 0 ? (
        <Button size="lg" className="w-full sm:w-auto sm:self-start" onClick={() => onChooseMany(open, "not")}>
          {answered ? r.suspects.aiNames.restNot : r.suspects.aiNames.noneNot}
        </Button>
      ) : (
        <DoneLine>{fmt(r.suspects.aiNames.done, { yes: rows.filter((x) => x.choice === "scammer").length, n: rows.length })}</DoneLine>
      )}
    </section>
  );
}

function SuspectLine({ row, ctx, onChoose }: { row: SuspectRow; ctx: BeatCtx; onChoose: (row: SuspectRow, c: SuspectChoice) => void }) {
  const [fixing, setFixing] = useState(false);
  const f = row.field;
  const value = displayValue(f, ctx.country, ctx.tz);
  const not = row.choice === "not";
  // the value (it opens its source), where it was seen in short, Edit; under it the row's question in full words, at
  // every width (taste-10 ruling 3); the answer beside it from 768. Nothing is pre-selected and no "probably" hint leans
  // either way.
  // where it was seen, short ("chat, 8:55 PM"): why it is asked is the question under the line
  const where = seenShort(f, ctx);
  const qid = useId();
  const asked = row.question && row.choice === null;
  return (
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} data-check={row.check || undefined} className="sus-row border-t border-line py-3">
      <div className="sus-id">
        <span className="sus-line">
          <button
            type="button"
            className={cn("sus-value lv-value min-w-0", not && "text-ink-2! line-through decoration-1", valueClass(f.key))}
            onClick={() => ctx.see(sourceRef(f, ctx))}
          >
            <Breakable value={value} />
            <span className="sr-only">{fmt(r.suspects.valueSource, { label: labelFor(row, ctx) })}</span>
          </button>
          <span className="sus-where" title={where}>
            {where}
          </span>
          {!not && !fixing && (
            <IconAction label={fmt(r.numbers.fixLabel, { label: labelFor(row, ctx) })} onClick={() => setFixing(true)}>
              <PencilSimple size={20} aria-hidden="true" />
            </IconAction>
          )}
        </span>
        {asked && (
          <p id={qid} data-question className="sus-q">
            {row.question}
          </p>
        )}
        {not && <p className="text-small text-ink-2">{r.suspects.notNote}</p>}
      </div>
      <Choice row={row} value={value} onChoose={onChoose} describedBy={asked ? qid : undefined} />
      {fixing && (
        <div className="sus-fix">
          <InlineEdit
            f={f}
            initial={value}
            country={ctx.country}
            onSave={(raw) => {
              const err = ctx.edit(f, raw);
              if (!err) setFixing(false);
              return err;
            }}
            onCancel={() => setFixing(false)}
          />
        </div>
      )}
    </li>
  );
}

/** Where a value appears, in short ("chat, 7:30 PM"), for the one-line row. */
function seenShort(f: ReviewField, ctx: BeatCtx): string {
  const s = f.source;
  if (s.kind === "chat") {
    const m = ctx.byId.get(s.messageId);
    return m ? fmt(r.suspects.shortChat, { time: formatClock(m.at, ctx.tz) }) : r.suspects.shortChatNoTime;
  }
  return s.kind === "receipt" ? r.suspects.seenReceipt : r.suspects.seenUser;
}

/**
 * Scammer's | Not the scammer's: two 48 px toggles (aria-pressed), two equal buttons in one fixed width. Both stay
 * neutral until the user taps one (U4 item 8, taste-9 ruling 9).
 */
function Choice({
  row,
  value,
  onChoose,
  describedBy,
}: {
  row: SuspectRow;
  value: string;
  onChoose: (row: SuspectRow, c: SuspectChoice) => void;
  describedBy?: string;
}) {
  const opt = (c: SuspectChoice, label: string) => {
    const on = row.choice === c;
    return (
      <button type="button" aria-pressed={on} onClick={() => onChoose(row, c)}>
        {on && <Check size={16} weight="bold" aria-hidden="true" />}
        {label}
        {/* each part names its identifier ("Scammer's, rbi.safecustody@oksbi"): the same two words on every row are
            otherwise ambiguous to voice control (R5 review M10) */}
        <span className="sr-only">, {value}</span>
      </button>
    );
  };
  return (
    // one answer per identifier: two parts, nothing pressed until the user taps one; a compact segmented toggle from
    // 1080 (taste-10 ruling 3), two equal buttons below it. The chosen part filled with ink.
    <div role="group" aria-label={fmt(r.suspects.choiceLabel, { value })} aria-describedby={describedBy} className="sus-choice">
      {opt("scammer", r.suspects.scammer)}
      {opt("not", r.suspects.not)}
    </div>
  );
}
