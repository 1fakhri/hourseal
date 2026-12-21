"use client";
// Check, page 3, "Who did you pay?" (build/mockups-v3 check-who.html): the payee the receipt shows, already in the
// report, then the scammer's details found in the chat, each with two compact choices (Scammer's | Not the scammer's)
// and a count of the answered ones. A row someone was unsure about says why in a line under it. Only the user's tap
// ever marks a row; the suggested ones can be answered together with one line button.
import { useEffect, useId, useRef, useState } from "react";
import { fmt, t } from "@/i18n";
import { formatClock } from "@/lib/case/format";
import type { ReviewField } from "@/lib/review/buildFields";
import type { PaidRow, SuspectChoice, SuspectRow } from "@/lib/review/beats";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";
import { Breakable } from "@/components/case/Breakable";
import { Notice } from "@/components/case/step";
import { TwoWay, labelOf, valueClass, type BeatCtx } from "./Beats";
import { InlineEdit, displayValue } from "./FieldEdit";

const r = t.review;
const s = r.suspects;

/**
 * What a row is: a case number is typed as one, with the words the chat wrote it with, never "Scammer's bank account";
 * an account the chat writes after a case word is "Account or case number" (its question asks which).
 */
function labelFor(row: SuspectRow, ctx: BeatCtx): string {
  if (row.caseNumber) return fmt(s.caseNumber, { quote: row.caseNumber.quote });
  if (row.caseLike && row.field.key === "suspect.account") return s.accountOrCase;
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
  /** the payees the receipts show, checked on the numbers page: shown first, read-only, as already in the report */
  paid?: PaidRow[];
  ctx: BeatCtx;
  onChoose: (row: SuspectRow, c: SuspectChoice) => void;
  /** every suggested detail (none anyone was unsure about) still open: the scammer's */
  onConfirmRest: () => void;
  /** one answer for several rows at once (the names only the AI found: "None of these is the scammer's") */
  onChooseMany?: (rows: SuspectRow[], c: SuspectChoice) => void;
}) {
  // names only the AI found: two or more are their own group, each name its own choice, one answer for the rest
  const aiNames = rows.filter((x) => x.check && x.field.key === "suspect.name" && !x.field.sides && !x.caseLike);
  const grouped = onChooseMany && aiNames.length > 1 ? new Set(aiNames.map((x) => x.key)) : new Set<string>();
  const chat = rows.filter((x) => !grouped.has(x.key));
  const answered = chat.filter((x) => x.choice !== null).length;
  const restOpen = chat.filter((x) => !x.check && x.choice === null);
  // after "Yes, these are the scammer's" (mock judging round 3): the rows it could not answer (someone was unsure
  // about them) are said by name under the list, and the first one is brought into view with its choices focused
  const left = chat.filter((x) => x.choice === null);
  const [bulked, setBulked] = useState(0);
  const leftLine =
    bulked > 0 && left.length > 0 && restOpen.length <= 1
      ? fmt(left.length === 1 ? s.leftOne : s.left, { n: left.length, names: left.map((x) => displayValue(x.field, ctx.country, ctx.tz)).join(", ") })
      : null;
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!bulked) return;
    const first = listRef.current?.querySelector<HTMLElement>('[data-suspect][data-choice="none"]');
    if (!first) return;
    first.querySelector<HTMLButtonElement>("button.choice")?.focus({ preventScroll: true });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    first.scrollIntoView?.({ block: "start", behavior: still ? "auto" : "smooth" });
  }, [bulked]);
  return (
    <div className="check-q">
      <h1 className="app-h1">{s.title}</h1>
      <p className="app-lead">{s.lead}</p>
      {paid.length > 0 && <FromReceipts rows={paid} ctx={ctx} />}
      {chat.length > 0 && (
        <section className="hs-block" aria-labelledby="who-chat">
          <div className="block-head">
            <h2 id="who-chat" className="app-h2">
              {s.restTitle}
            </h2>
            <span className="small">{fmt(s.answered, { n: answered, total: chat.length })}</span>
          </div>
          <ul ref={listRef} className="who-list">
            {chat.map((row) => (
              <WhoLine
                key={row.key}
                row={row}
                ctx={ctx}
                onChoose={onChoose}
                // the rows left, by count and name, at the top of the first one (where the page brings the user)
                lead={leftLine && row.key === left[0].key ? leftLine : undefined}
              />
            ))}
          </ul>
          {restOpen.length > 1 && (
            <Button
              variant="line"
              className="mt-4"
              onClick={() => {
                onConfirmRest();
                setBulked((n) => n + 1);
              }}
            >
              {s.confirmRest}
            </Button>
          )}
          {/* said to a screen reader from a region that is always there (the visible line is in the row) */}
          <p role="status" className="sr-only">
            {leftLine}
          </p>
        </section>
      )}
      {grouped.size > 0 && onChooseMany && <AiNames rows={aiNames} ctx={ctx} onChoose={onChoose} onChooseMany={onChooseMany} />}
    </div>
  );
}

/**
 * "From your receipt": the scammer's account or UPI ID the receipt shows, confirmed on the numbers page, so this page
 * never reads as if it skipped it. Read-only, never counted among the details the user marks.
 */
function FromReceipts({ rows, ctx }: { rows: PaidRow[]; ctx: BeatCtx }) {
  const one = rows.length === 1;
  return (
    <section aria-labelledby="paid-title" data-paid-list className="hs-block">
      <h2 id="paid-title" className="app-h2">
        {one ? s.fromReceipt : s.fromReceipts}
      </h2>
      <p className="small mt-1 text-[15px]">{one ? s.fromReceiptLead : s.fromReceiptsLead}</p>
      <ul className="who-list mt-3">
        {rows.map((row) => {
          const label = labelOf(row.field, ctx.country);
          return (
            <li key={row.key} data-paid={row.key} className="who-li paid">
              <div className="min-w-0">
                <span className={cn("who-v", valueClass(row.field.key))}>
                  <Breakable value={displayValue(row.field, ctx.country, ctx.tz)} />
                </span>
                <span className="small block">{row.bank ? fmt(s.paid.bank, { label, bank: row.bank }) : label}</span>
              </div>
              <span className="small in-report">
                <Icon name="check" size={16} />
                {s.inReport}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One detail from the chat: the value, what it is and where, why it is asked; Edit; the two choices. */
function WhoLine({
  row,
  ctx,
  onChoose,
  lead,
}: {
  row: SuspectRow;
  ctx: BeatCtx;
  onChoose: (row: SuspectRow, c: SuspectChoice) => void;
  /** a line over the row, the whole width (the rows the bulk answer left) */
  lead?: string;
}) {
  const [fixing, setFixing] = useState(false);
  const qid = useId();
  const f = row.field;
  const value = displayValue(f, ctx.country, ctx.tz);
  const not = row.choice === "not";
  const asked = !!row.question && row.choice === null;
  const label = labelFor(row, ctx);
  return (
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} data-check={row.check || undefined} className="who-li">
      {lead && (
        <div data-left aria-hidden className="col-span-full">
          <Notice tone="check">{lead}</Notice>
        </div>
      )}
      <div className="min-w-0">
        <span className={cn("who-v", not && "text-ink-3 line-through decoration-1", valueClass(f.key))}>
          <Breakable value={value} />
        </span>
        <p className="small">
          {`${label}, ${seenShort(f, ctx)}`}
          {!not && !fixing && (
            <>
              {" "}
              <button type="button" className="inline-link" aria-label={fmt(r.numbers.fixLabel, { label })} onClick={() => setFixing(true)}>
                {s.edit}
              </button>
            </>
          )}
        </p>
        {asked && (
          <p id={qid} data-question className="who-q">
            {row.question}
          </p>
        )}
        {not && <p className="small">{s.notNote}</p>}
      </div>
      <TwoWay
        label={fmt(s.choiceLabel, { value })}
        value={row.choice}
        named={value}
        describedBy={asked ? qid : undefined}
        options={[
          ["scammer", s.scammer],
          ["not", s.not],
        ]}
        onChoose={(c) => onChoose(row, c)}
      />
      {fixing && (
        <div className="who-fix">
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

/** Where a value appears, in short ("chat, 7:30 PM"). */
function seenShort(f: ReviewField, ctx: BeatCtx): string {
  const src = f.source;
  if (src.kind === "chat") {
    const m = ctx.byId.get(src.messageId);
    return m ? fmt(s.shortChat, { time: formatClock(m.at, ctx.tz) }) : s.shortChatNoTime;
  }
  return src.kind === "receipt" ? s.seenReceipt : s.seenUser;
}

/** "Names only the AI found": their own group, a choice per name, one answer for the names not yet answered. */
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
    <section aria-labelledby="ai-names-title" data-ai-names={rows.length} className="hs-block">
      <h2 id="ai-names-title" className="app-h2">
        {s.aiNames.title}
      </h2>
      <p className="small mt-1 text-[15px]">{s.aiNames.lead}</p>
      <ul className="who-list mt-3">
        {rows.map((row) => {
          const value = displayValue(row.field, ctx.country, ctx.tz);
          return (
            <li key={row.key} data-suspect={row.key} data-choice={row.choice ?? "none"} className="who-li">
              <div className="min-w-0">
                <span className="who-v">{value}</span>
                <span className="small block">{seenShort(row.field, ctx)}</span>
              </div>
              <TwoWay
                label={fmt(s.choiceLabel, { value })}
                value={row.choice}
                named={value}
                options={[
                  ["scammer", s.scammer],
                  ["not", s.not],
                ]}
                onChoose={(c) => onChoose(row, c)}
              />
            </li>
          );
        })}
      </ul>
      {open.length > 0 ? (
        <Button variant="line" className="mt-4" onClick={() => onChooseMany(open, "not")}>
          {answered ? s.aiNames.restNot : s.aiNames.noneNot}
        </Button>
      ) : (
        <p className="small mt-3">{fmt(s.aiNames.done, { yes: rows.filter((x) => x.choice === "scammer").length, n: rows.length })}</p>
      )}
    </section>
  );
}
