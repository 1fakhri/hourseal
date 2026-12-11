"use client";
// Beat 3, "Who did you pay?": the scammer's identifiers from the chat. Rows someone was unsure about ("Check this")
// each get their own two-way choice; the rest is a short read-only list behind one group answer, and "Change one"
// gives each of those a single "Not the scammer's" toggle. Only the user's tap ever marks a row not the scammer's.
import { useState } from "react";
import { Check, CheckCircle, FileMagnifyingGlass, PencilSimple } from "@phosphor-icons/react/dist/ssr";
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
      <CheckCircle size={20} aria-hidden="true" />
      {r.suspects.confirmRest}
    </Button>
  );
  return (
    <div className="flex flex-col gap-5">
      {paid.length > 0 && <FromReceipts rows={paid} ctx={ctx} />}
      <p className="text-small text-ink-secondary">{r.suspects.lead}</p>
      {check.length > 0 && (
        <div className="flex flex-col gap-2">
          {rest.length > 0 && <h3 className="text-small font-semibold text-ink-secondary">{r.suspects.checkTitle}</h3>}
          <ul className="flex flex-col gap-2">
            {check.map((row) => (
              <SuspectLine key={row.key} row={row} ctx={ctx} onChoose={onChoose} />
            ))}
          </ul>
        </div>
      )}
      {grouped.size > 0 && onChooseMany && <AiNames rows={aiNames} ctx={ctx} onChoose={onChoose} onChooseMany={onChooseMany} />}
      {rest.length > 0 && (
        <div className="flex flex-col gap-2">
          {check.length > 0 && <h3 className="text-small font-semibold text-ink-secondary">{r.suspects.restTitle}</h3>}
          <div className="overflow-hidden rounded-panel border border-line bg-surface">
            {/* two columns (from md; from xl while changing, where each row also holds its actions), 1 px gaps as the
                rules; an odd last row takes the whole width */}
            <ul
              data-rest-list
              className={cn(
                "grid gap-px bg-line [&>li]:bg-surface",
                changing ? "xl:grid-cols-2 xl:[&>li:last-child:nth-child(odd)]:col-span-2" : "md:grid-cols-2 md:[&>li:last-child:nth-child(odd)]:col-span-2",
              )}
            >
              {rest.map((row) =>
                changing ? <ChangeLine key={row.key} row={row} ctx={ctx} onChoose={onChoose} /> : <CompactLine key={row.key} row={row} ctx={ctx} />,
              )}
            </ul>
            {/* on phones the group answer is the sticky one below the card (U6 item 2): the footer keeps "Change one" */}
            <div className={cn("flex flex-col gap-2 border-t border-line bg-subtle/40 p-3 sm:flex-row sm:items-center md:px-4", changing && restOpen > 0 && "max-md:hidden")}>
              {/* one exit at a time (UI gate 2, m13): while changing, the group answer also ends the change; "Done"
                  shows only once nothing is left to answer */}
              {restOpen > 0 ? (
                // the open beat's one next thing to do: the filled primary (M8)
                confirmRest("w-full max-md:hidden sm:w-auto")
              ) : (
                <DoneLine>{restNo ? fmt(r.suspects.summary, { yes: rest.length - restNo, no: restNo }) : fmt(r.suspects.summaryAll, { yes: rest.length })}</DoneLine>
              )}
              {!(changing && restOpen > 0) && (
                <Button variant="ghost" className="w-full sm:ml-auto sm:w-auto" aria-expanded={changing} onClick={() => setChanging((v) => !v)}>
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
 * "From your receipts (you checked these above)" (U10 item 2): the scammer's accounts and UPI IDs the receipts show,
 * already confirmed in the numbers beat, so the step never reads as if it skipped them. Styled as the short list below
 * (two columns from md), with no buttons: nothing to answer here, and they are not counted among the marked ones.
 */
function FromReceipts({ rows, ctx }: { rows: PaidRow[]; ctx: BeatCtx }) {
  return (
    <section aria-labelledby="paid-title" data-paid-list className="flex flex-col gap-2">
      <h3 id="paid-title" className="text-small font-semibold text-ink-secondary">
        {r.suspects.paid.title}
      </h3>
      <div className="overflow-hidden rounded-panel border border-line bg-surface">
        <ul className="grid gap-px bg-line md:grid-cols-2 [&>li]:bg-surface md:[&>li:last-child:nth-child(odd)]:col-span-2">
          {rows.map((row) => {
            const label = labelOf(row.field, ctx.country);
            return (
              <li key={row.key} data-paid={row.key} className="flex min-w-0 flex-col px-4 py-2">
                <span className={cn("min-w-0 text-[17px] font-semibold leading-7 text-ink", valueClass(row.field.key, row.field.value))}>
                  <Breakable value={displayValue(row.field, ctx.country, ctx.tz)} />
                </span>
                <span className="text-caption text-ink-secondary">{row.bank ? fmt(r.suspects.paid.bank, { label, bank: row.bank }) : label}</span>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-line bg-subtle/40 p-3 md:px-4">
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
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} className="flex min-w-0 flex-col px-4 py-2">
      <span className="flex items-center justify-between gap-2">
        <span className={cn("min-w-0 text-[17px] font-semibold leading-7", not ? "text-ink-secondary line-through decoration-1" : "text-ink", valueClass(f.key, f.value))}>
          <Breakable value={displayValue(f, ctx.country, ctx.tz)} />
        </span>
        {row.choice === "scammer" && <Check size={16} weight="bold" aria-label={r.suspects.scammer} className="shrink-0 text-ok" />}
      </span>
      <span className="text-caption text-ink-secondary">
        {labelFor(row, ctx)} · {seenText(f, ctx)}
        {not && <span className="font-medium"> · {r.suspects.not}</span>}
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
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} className="flex min-w-0 flex-col gap-2 px-4 py-1.5">
      {/* phones: the value and what it is at full width (never under an action), the two actions under them at the
          right; wider: the actions beside both lines */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
        <span className={cn("col-span-2 min-w-0 text-[17px] font-semibold leading-7 md:col-span-1", not ? "text-ink-secondary line-through decoration-1" : "text-ink", valueClass(f.key, f.value))}>
          <Breakable value={value} />
        </span>
        <span role="group" aria-label={fmt(r.suspects.choiceLabel, { value })} className="col-span-2 row-start-3 -mr-2 flex shrink-0 items-center justify-end gap-1 md:col-span-1 md:col-start-2 md:row-span-2 md:row-start-1">
          {!not && !fixing && (
            <IconAction label={fmt(r.numbers.fixLabel, { label: labelFor(row, ctx) })} onClick={() => setFixing(true)}>
              <PencilSimple size={20} aria-hidden="true" />
            </IconAction>
          )}
          <button
            type="button"
            aria-pressed={not}
            onClick={() => onChoose(row, not ? "scammer" : "not")}
            className={cn(
              "inline-flex min-h-12 items-center gap-1.5 whitespace-nowrap rounded-control border px-3 text-small font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
              not ? "border-accent-ink bg-accent-wash text-ink" : "border-line-strong bg-surface text-ink hover:bg-subtle",
            )}
          >
            {not && <Check size={16} weight="bold" aria-hidden="true" />}
            {r.suspects.not}
          </button>
        </span>
        <span className="col-span-2 row-start-2 min-w-0 text-caption text-ink-secondary md:col-span-1">
          {labelFor(row, ctx)} · {seenText(f, ctx)}
        </span>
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

function seenText(f: ReviewField, ctx: BeatCtx): string {
  const s = f.source;
  if (s.kind === "chat") {
    const m = ctx.byId.get(s.messageId);
    return fmt(r.suspects.seenChat, { time: m ? formatClock(m.at, ctx.tz) : "" }).replace(/, $/, "");
  }
  return s.kind === "receipt" ? r.suspects.seenReceipt : r.suspects.seenUser;
}

/** A "Check this" row: its one question and its own two-way choice. */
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
      className={cn("flex flex-col gap-3 rounded-panel border px-4 py-3.5", open.length ? "border-check/40 bg-check-wash" : "border-line bg-surface")}
    >
      <div className="flex flex-col gap-0.5">
        <h3 id="ai-names-title" className="text-[17px] font-semibold leading-[26px] text-ink">
          {r.suspects.aiNames.title}
        </h3>
        <p className="text-small text-ink">{r.suspects.aiNames.lead}</p>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {rows.map((row) => (
          <li key={row.key} data-suspect={row.key} data-choice={row.choice ?? "none"} className="flex flex-col gap-2 py-2.5 md:flex-row md:items-center md:justify-between md:gap-4">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
              <span className="text-[17px] font-semibold leading-7 text-ink">{displayValue(row.field, ctx.country, ctx.tz)}</span>
              <span className="text-small text-ink-secondary">{seenText(row.field, ctx)}</span>
            </span>
            <Choice row={row} value={displayValue(row.field, ctx.country, ctx.tz)} onChoose={onChoose} />
          </li>
        ))}
      </ul>
      {open.length > 0 ? (
        <Button size="lg" className="w-full sm:w-auto sm:self-start" onClick={() => onChooseMany(open, "not")}>
          <CheckCircle size={20} aria-hidden="true" />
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
  const ask = row.check && row.choice === null;
  // more than 16 characters: what fits beside two 48 px icons in a 390 px phone's row
  const long = value.length > 16;
  const actions = (
    <>
      <IconAction label={fmt(r.seeSourceLabel, { label: labelFor(row, ctx) })} onClick={() => ctx.see(sourceRef(f, ctx))}>
        <FileMagnifyingGlass size={20} aria-hidden="true" />
      </IconAction>
      {!not && !fixing && (
        <IconAction label={fmt(r.numbers.fixLabel, { label: labelFor(row, ctx) })} onClick={() => setFixing(true)}>
          <PencilSimple size={20} aria-hidden="true" />
        </IconAction>
      )}
    </>
  );
  return (
    <li
      data-suspect={row.key}
      data-choice={row.choice ?? "none"}
      className={cn("flex flex-col gap-2 rounded-panel border px-4 py-2.5 transition-colors duration-150", ask ? "border-check/40 bg-check-wash" : "border-line bg-surface")}
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* phones: what it is above the value; wider: beside it, one line less per row. A long value (a UPI ID)
              gets its line to itself, the two icons beside what it is (as in the numbers) */}
          <div className="flex items-center justify-between gap-2 md:hidden">
            {/* the separator drops at a wrap (UI gate 2, m2) */}
            <span className="meta-clip block min-w-0 text-small text-ink-secondary">
              <span className="meta-line">
                <span>{labelFor(row, ctx)}</span>
                <span>{seenText(f, ctx)}</span>
              </span>
            </span>
            {long && <span className="-mr-3 flex shrink-0">{actions}</span>}
          </div>
          {/* a value still too long to sit beside the icons pushes them onto their own line (never painted under them) */}
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
              <span className={cn("min-w-0 text-[17px] font-semibold leading-7", not ? "text-ink-secondary line-through decoration-1" : "text-ink", valueClass(f.key, f.value))}>
          <Breakable value={value} />
        </span>
              <span className="hidden text-small text-ink-secondary md:inline">
                {labelFor(row, ctx)} · {seenText(f, ctx)}
              </span>
            </span>
            {/* phone: the two quiet actions as icons beside the value (48 px each) */}
            {!long && <span className="-mr-3 ml-auto flex shrink-0 md:hidden">{actions}</span>}
          </div>
          {row.question && row.choice === null && (
            // the pill above the question on a phone, beside it from md up, the question's lines aligned with each
            // other (never wrapping back under the pill: U4 item 8)
            <p className="flex flex-col items-start gap-1 text-small font-medium text-ink md:flex-row md:gap-2">
              {ask && (
                <>
                  <span className="mt-px inline-flex shrink-0 items-center rounded-full bg-surface px-2 py-px text-caption font-semibold text-check">{r.suspects.check}</span>
                  <span className="sr-only">{r.suspects.pillSep}</span>
                </>
              )}
              <span data-question className="min-w-0">
                {row.question}
              </span>
            </p>
          )}
          {not && <p className="text-small text-ink-secondary">{r.suspects.notNote}</p>}
        </div>
        <div className="flex items-center gap-1">
          <div className="hidden shrink-0 md:flex">{actions}</div>
          <Choice row={row} value={value} onChoose={onChoose} />
        </div>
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

/**
 * Scammer's | Not the scammer's: two 48 px toggles (aria-pressed); a suggestion is a hint in words ("(likely)"), never
 * drawn like a choice: both stay neutral until the user taps one (U4 item 8).
 */
function Choice({ row, value, onChoose }: { row: SuspectRow; value: string; onChoose: (row: SuspectRow, c: SuspectChoice) => void }) {
  const opt = (c: SuspectChoice, label: string) => {
    const on = row.choice === c;
    const hint = row.choice === null && row.suggest === c && row.check;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onChoose(row, c)}
        className={cn(
          // a label longer than its half ("Not the scammer's (likely)") wraps inside its own button at 360-390 px, never
          // past the group's edge (U6 item 4)
          "inline-flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-center text-small leading-5 font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
          // the selected state is the accent wash with an accent-ink ring, whichever side it is
          on ? "bg-accent-wash text-ink shadow-[inset_0_0_0_2px_var(--accent-ink)]" : "text-ink-secondary hover:bg-surface hover:text-ink",
        )}
      >
        {on && <Check size={16} weight="bold" aria-hidden="true" />}
        {/* the hint is part of the label, never a pill over the border (UI gate 2, m3) */}
        {hint ? fmt(r.suspects.likelyLabel, { label }) : label}
      </button>
    );
  };
  return (
    <div role="group" aria-label={fmt(r.suspects.choiceLabel, { value })} className="flex w-full shrink-0 gap-1 rounded-control border border-line bg-subtle p-1 md:w-auto md:min-w-[310px]">
      {opt("scammer", r.suspects.scammer)}
      {opt("not", r.suspects.not)}
    </div>
  );
}
