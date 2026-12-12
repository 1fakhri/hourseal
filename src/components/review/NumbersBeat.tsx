"use client";
// Beat 2, "These match your receipt": the numbers read from the receipt (and the payee it names), confirmed as a
// group. Flagged rows come first, each with its reason. One field layout from top to bottom, label over value on rules,
// at every width (taste-8 ruling 10); each transfer its own small group. A row opens its source in the source sheet: no
// receipt thumbnail beside the list (its text was too small to read, and the source link covers it).
import { useState, type ReactNode } from "react";
import { CaretRight, Chats, Check, PencilSimple, Question, Receipt, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { LOOKALIKE_REASON } from "@/lib/review/buildFields";
import { amountSource, gapLine, numberGroups, type MismatchItem, type NumberRow, type PayChoice } from "@/lib/review/beats";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Choices, StickyAnswer, TwoWay, labelOf, sourceRef, valueClass, type BeatCtx } from "./Beats";
import { InlineEdit, MONO, displayValue, parseInput, showValue } from "./FieldEdit";
import { Breakable } from "@/components/case/Breakable";
import { Chip } from "./Sources";

const r = t.review;

function originChip(row: Pick<NumberRow, "field" | "filled" | "edited">, confirmed: boolean) {
  if (confirmed) return <Chip tone="ok" icon={<Check size={14} weight="bold" aria-hidden="true" />}>{r.numbers.confirmedBy}</Chip>;
  if (row.edited) return <Chip tone="info" icon={<PencilSimple size={14} aria-hidden="true" />}>{r.numbers.edited}</Chip>;
  const s = row.field.source.kind;
  if (s === "receipt") return <Chip icon={<Receipt size={14} aria-hidden="true" />}>{row.filled ? r.numbers.filled : r.numbers.read}</Chip>;
  if (s === "chat") return <Chip icon={<Chats size={14} aria-hidden="true" />}>{r.numbers.chat}</Chip>;
  return <Chip icon={<UserCircle size={14} aria-hidden="true" />}>{r.numbers.user}</Chip>;
}

/** The OCR's own doubt, said plainly. */
const plainReason = (reason: string) => (reason === LOOKALIKE_REASON ? r.mismatch.hardToRead : reason);

/** flagged rows first, the rest in their order */
const flaggedFirst = (rows: NumberRow[]) => [...rows.filter((x) => x.flagged), ...rows.filter((x) => !x.flagged)];

export function NumbersBody({
  rows,
  allFromReceipt,
  done,
  ctx,
  onConfirm,
  onUndo,
  onPay,
  onAmount,
  gaps = [],
}: {
  rows: NumberRow[];
  /** settled mismatches whose value the receipt does not show (UI gate 2, M15): a note each, never hidden */
  gaps?: MismatchItem[];
  /** every row is from the receipt and none is flagged: "These match your receipt" */
  allFromReceipt: boolean;
  done: boolean;
  ctx: BeatCtx;
  onConfirm: () => void;
  onUndo: () => void;
  /** a payment the AI left out: the user's "Yes, it's mine" / "Not my payment" */
  onPay: (row: NumberRow, c: PayChoice) => void;
  /** a payment whose amount the chat does not state: the amount the user chose or typed */
  onAmount: (row: NumberRow, amount: string) => void;
}) {
  const [fixing, setFixing] = useState<string | null>(null);
  // "Enter the amount" open for this row (its field id)
  const [typing, setTyping] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // "Something's wrong? Edit a number": each row's Edit shows only after this (F4, UI gate 2 M9)
  const [editing, setEditing] = useState(false);
  // a row's origin chip shows only where it is not the receipt (or the user changed it): not on every row
  const fromChat = rows.some((x) => x.field.value.trim() && x.field.source.kind === "chat");
  // transfers in their own small groups when there are several (Indonesia: one per receipt), each with the paid-to
  // details read from its own receipt
  const groups = numberGroups(rows);
  const transfers = groups.transfers.map((g, i) => ({ title: fmt(r.transfer, { n: i + 1 }), rows: flaggedFirst(g.rows) }));
  const rest = groups.rest;
  const line = (row: NumberRow) => {
    const f = row.field;
    const empty = !f.value.trim();
    const removed = row.pay?.choice === "remove" || !!row.ask?.removed;
    const confirmed = done && !empty && !removed;
    // a payment asked about keeps its question until the user answers it
    const asking = (!!row.pay && row.pay.choice === null) || (!!row.ask && row.ask.chosen === null && !row.ask.removed);
    // "How much did you send here?": no amount is shown until the user says one
    const unsaid = !!row.ask && row.ask.chosen === null && !row.ask.removed;
    // flush to the content edge at every state: a flagged row says so in its reason line, never with a bar (taste-8
    // ruling 3)
    const shown = displayValue(f, ctx.country, ctx.tz);
    const label = labelOf(f, ctx.country);
    // the whole row opens its source in the source sheet (UI gate 2, M9), at every width. Editing is behind one
    // "Something's wrong? Edit a number".
    const see = () => ctx.see(sourceRef(f, ctx));
    const head = (
      <>
        {/* the label 15/22 in ink-2 over the value 17/26 (handoff "label/value rows"); its origin after it in words */}
        <span className="text-small text-ink-2">{label}</span>
        {!empty && !unsaid && (
          <span
            className={cn(
              // an identifier in mono at body size and regular weight, never louder than the rest (taste-8 ruling 8)
              "min-w-0 leading-[26px]",
              MONO.has(f.key) ? "text-[16px] font-normal" : "text-[17px] font-medium",
              removed ? "text-ink-2 line-through decoration-1" : "text-ink",
              valueClass(f.key, f.value),
              // a long value (a UPI ID) may wrap on a narrow phone rather than run under the chevron
              // (important: .mono, an account's class, and .num, an amount's or a time's, are unlayered and would
              // otherwise keep it from breaking: U4 fix round 1, U5 item 5)
              "max-[420px]:whitespace-normal! max-[420px]:[overflow-wrap:anywhere]!",
            )}
          >
            {/* an identifier breaks after its @ . / - _ first, never leaving a lone letter (U6 item 5) */}
            {MONO.has(f.key) ? <Breakable value={shown} /> : shown}
          </span>
        )}
        {/* where it came from, in words, on its own line under the value: a wrapped origin beside the label pushed one
            column's value down against the other's (R2 review, Minor 12) */}
        {/* "read from your receipt" is said once, in the lead above the list (taste-7 ruling 5): a row says where it came
            from only when that is not the receipt, or the user changed it */}
        {!empty && (confirmed || row.edited || f.source.kind !== "receipt") && <span className="text-small text-ink-2">{originChip(row, confirmed)}</span>}
      </>
    );
    return (
      <li
        key={f.id}
        data-field={f.id}
        className={cn(
          "flex min-w-0 flex-col gap-1 border-t border-line",
        )}
      >
        {empty ? (
          <div className="flex min-h-12 flex-col justify-center pt-2.5">{head}</div>
        ) : (
          <button
            type="button"
            data-source-row
            onClick={see}
            className="group flex min-h-12 w-full min-w-0 items-center gap-3 py-2.5 pr-1 text-left transition-colors duration-150 hover:bg-[rgba(20,35,42,0.04)]"
          >
            {/* the visible label and value are the name (WCAG 2.5.3); what the tap does is said after them */}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              {head}
              <span className="sr-only">{r.seeSourceHint}</span>
            </span>
            <CaretRight size={20} aria-hidden="true" className="shrink-0 text-ink-2 transition-transform duration-150 group-hover:translate-x-0.5" />
          </button>
        )}
        {editing && !empty && !removed && !row.ask && fixing !== f.id && (
          <div className="-mt-2 flex justify-end pb-1">
            <Button variant="ghost" aria-label={fmt(r.numbers.fixLabel, { label })} onClick={() => setFixing(f.id)}>
              <PencilSimple size={20} aria-hidden="true" />
              {r.numbers.fix}
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-1.5 pb-2.5 empty:hidden">
        {row.flagged && !confirmed && f.reason && (!(row.pay || row.ask) || asking) && (
          <p className="flex items-start gap-2 text-small font-medium text-needs">
            <Question size={20} aria-hidden="true" className="mt-px shrink-0" />
            {plainReason(f.reason)}
          </p>
        )}
        {removed && <p className="text-small text-ink-2">{r.numbers.removedNote}</p>}
        {row.pay && (
          <TwoWay
            label={fmt(r.numbers.choiceLabel, { value: shown })}
            value={row.pay.choice}
            options={[
              ["keep", r.numbers.keep],
              ["remove", r.numbers.remove],
            ]}
            onChoose={(c) => onPay(row, c)}
          />
        )}
        {row.ask && (
          <Choices
            label={r.numbers.amountChoiceLabel}
            stacked
            value={row.ask.removed ? "remove" : row.ask.chosen === null ? (typing === f.id ? "type" : null) : row.ask.choices.includes(row.ask.chosen) ? row.ask.chosen : "type"}
            options={[
              // each amount with where it comes from (U4 item 6): "On your receipt" (always first when there is one), or
              // the message that names it, quoted as the chronology quotes the chat
              ...row.ask.choices.map((v, i): [string, ReactNode] => [
                v,
                <span key={v} className="flex min-w-0 flex-col items-start text-left">
                  <span className="num">{showValue("payment.amount", v, ctx.country, ctx.tz)}</span>
                  <span data-choice-from className="choice-hint [overflow-wrap:anywhere]">
                    {amountSource(row.ask!.from[i], v, ctx)}
                  </span>
                </span>,
              ]),
              ["type", row.ask.chosen !== null && !row.ask.choices.includes(row.ask.chosen) ? <span className="num">{showValue("payment.amount", row.ask.chosen, ctx.country, ctx.tz)}</span> : r.numbers.enterAmount],
              // a receipt backs it: the money went somewhere, so only how much is asked
              ...(row.ask.backed ? [] : [["remove", r.numbers.remove] as [string, ReactNode]]),
            ]}
            onChoose={(v) => {
              if (v === "type") return setTyping(f.id);
              setTyping(null);
              if (v === "remove") onPay(row, "remove");
              else onAmount(row, v);
            }}
          />
        )}
        {row.ask && typing === f.id && (
          <div className="pt-1">
            <InlineEdit
            f={f}
            initial=""
            label={r.numbers.enterAmount}
            help={r.numbers.enterHelp}
            country={ctx.country}
            onSave={(raw) => {
              const [v, err] = parseInput(f, raw, ctx.country, ctx.tz);
              if (err !== null) return err;
              setTyping(null);
              onAmount(row, v);
              return null;
            }}
            onCancel={() => setTyping(null)}
            />
          </div>
        )}
        {(empty || fixing === f.id) && (
          <div className="pt-1">
            <InlineEdit
            f={f}
            initial={f.key === "victim.bank" ? "" : displayValue(f, ctx.country, ctx.tz)}
            label={f.key === "victim.bank" ? r.bank.add : undefined}
            placeholder={f.key === "victim.bank" ? r.bank.placeholder[ctx.country] : undefined}
            country={ctx.country}
            focus={!empty}
            onSave={(raw) => {
              const err = ctx.edit(f, raw);
              if (!err) {
                setFixing(null);
                setSaved(true);
              }
              return err;
            }}
            onCancel={empty ? undefined : () => setFixing(null)}
            />
          </div>
        )}
        </div>
      </li>
    );
  };
  // label/value rows on rules (no frame), one column at every width: one field layout top to bottom (taste-8 ruling 10)
  const list = (xs: NumberRow[]) => <ul className="grid border-b border-line">{xs.map((x) => line(x))}</ul>;

  const confirmButton = (className: string) => (
    <Button
      size="lg"
      className={className}
      onClick={() => {
        setSaved(false);
        setEditing(false);
        onConfirm();
      }}
    >
      {allFromReceipt ? r.numbers.confirm : r.numbers.confirmMixed}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-2">{fromChat ? r.numbers.leadMixed : allFromReceipt ? r.numbers.lead : r.numbers.leadFlagged}</p>
      {gaps.map((m) => (
        <p key={m.key} data-receipt-gap={m.kind} className="flex items-start gap-2 py-1 text-small text-ink">
          <Question size={20} aria-hidden="true" className="mt-px shrink-0 text-needs" />
          <span>{gapLine(m, ctx.country, ctx.tz)}</span>
        </p>
      ))}
      <div className="grid items-start gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          {transfers.length > 0 && (
            <div className="flex flex-col gap-6">
              {transfers.map((g) => (
                <div key={g.title} className="flex min-w-0 flex-col gap-2">
                  <h3>{g.title}</h3>
                  {list(g.rows)}
                </div>
              ))}
            </div>
          )}
          {rest.length > 0 && (
            <div className="flex flex-col gap-2">
              {transfers.length > 0 && <h3>{r.paidTo}</h3>}
              {list(flaggedFirst(rest))}
            </div>
          )}
          {saved && !done && (
            <p role="status" className="text-small text-brand">
              {r.numbers.afterFix}
            </p>
          )}
          {done ? (
            <Button variant="ghost" className="self-start" aria-label={r.numbers.undoLabel} onClick={onUndo}>
              {r.numbers.undo}
            </Button>
          ) : (
            // phones: the primary stays on the screen while the beat is (U6 item 2)
            <StickyAnswer>{confirmButton("w-full")}</StickyAnswer>
          )}
          {!done && (
            // the open beat's one next thing to do: the filled primary (UI gate 2, M8); on phones it is the sticky one above
            // each action on one line; the second goes under the first when the column is too narrow for both (a
            // two-line button read as two buttons: taste-7, in-09)
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
              {confirmButton("w-full max-md:hidden sm:w-auto sm:whitespace-nowrap")}
              <Button variant="ghost" className="self-start sm:self-auto sm:whitespace-nowrap" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
                {!editing && <PencilSimple size={20} aria-hidden="true" />}
                {editing ? r.numbers.editDone : r.numbers.editToggle}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
