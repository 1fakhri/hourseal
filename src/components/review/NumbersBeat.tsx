"use client";
// Beat 2, "These match your receipt": the numbers read from the receipt (and the payee it names), confirmed as a
// group. Flagged rows come first, each with its reason; on wide screens the receipt sits beside the list (the chosen
// row's number ringed) and the rows run in two columns, each transfer its own small group.
import { useState, type ReactNode } from "react";
import { CaretRight, Chats, Check, CheckCircle, PencilSimple, Receipt, UserCircle, Warning } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ReceiptSlot } from "@/lib/case/data";
import type { Bbox } from "@/lib/ocr/receipt";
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
  selected,
  onSelect,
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
  selected: string | null;
  onSelect: (id: string) => void;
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
  // nothing is chosen until the user asks for a row's source: then its number is ringed on the receipt
  const sel = rows.find((x) => x.field.id === selected);
  const first = rows.find((x) => x.field.source.kind === "receipt");
  const shownSrc = (sel?.field.source.kind === "receipt" ? sel.field.source : first?.field.source) as { kind: "receipt"; fileId: string } | undefined;
  const boxes = rows.filter((x) => x.field.source.kind === "receipt" && shownSrc && (x.field.source as { fileId: string }).fileId === shownSrc.fileId);

  const line = (row: NumberRow, wide = false) => {
    const f = row.field;
    const empty = !f.value.trim();
    const removed = row.pay?.choice === "remove" || !!row.ask?.removed;
    const confirmed = done && !empty && !removed;
    // a payment asked about keeps its question until the user answers it
    const asking = (!!row.pay && row.pay.choice === null) || (!!row.ask && row.ask.chosen === null && !row.ask.removed);
    // "How much did you send here?": no amount is shown until the user says one
    const unsaid = !!row.ask && row.ask.chosen === null && !row.ask.removed;
    const on = sel?.field.id === f.id;
    const shown = displayValue(f, ctx.country, ctx.tz);
    const label = labelOf(f, ctx.country);
    // the whole row opens its source (UI gate 2, M9): beside the list on wide screens (the number ringed on the
    // receipt), in the source sheet on phones. Editing is behind one "Something's wrong? Edit a number".
    const see = () => (window.matchMedia("(min-width: 1024px)").matches ? onSelect(f.id) : ctx.see(sourceRef(f, ctx)));
    const head = (
      <>
        {/* on the flagged wash the label is full ink (secondary ink is under 4.5:1 there in dark) */}
        <span className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-small", row.flagged && !confirmed ? "text-ink" : "text-ink-secondary")}>
          {label}
          {!empty && (confirmed || row.edited || row.filled || f.source.kind !== "receipt") && originChip(row, confirmed)}
        </span>
        {!empty && !unsaid && (
          <span
            className={cn(
              "min-w-0 text-[17px] font-semibold leading-7",
              removed ? "text-ink-secondary line-through decoration-1" : "text-ink",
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
      </>
    );
    return (
      <li
        key={f.id}
        data-field={f.id}
        className={cn(
          "flex min-w-0 flex-col gap-1.5 transition-colors duration-150",
          wide && "xl:col-span-2",
          row.flagged && !confirmed ? "bg-check-wash" : "bg-surface",
          // the row whose source is shown: an accent bar (a fill would read as flagged)
          on && "lg:shadow-[inset_4px_0_0_var(--accent-ink)]",
        )}
      >
        {empty ? (
          <div className="flex min-h-12 flex-col justify-center px-4 pt-2.5">{head}</div>
        ) : (
          <button
            type="button"
            data-source-row
            onClick={see}
            className="group flex min-h-12 w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-subtle/60"
          >
            {/* the visible label and value are the name (WCAG 2.5.3); what the tap does is said after them */}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              {head}
              <span className="sr-only">{r.seeSourceHint}</span>
            </span>
            <CaretRight size={20} aria-hidden="true" className={cn("shrink-0 text-ink-secondary transition-transform duration-150 group-hover:translate-x-0.5", on && "text-accent-ink")} />
          </button>
        )}
        {editing && !empty && !removed && !row.ask && fixing !== f.id && (
          <div className="-mt-2 flex justify-end px-2 pb-1">
            <Button variant="ghost" className="px-3" aria-label={fmt(r.numbers.fixLabel, { label })} onClick={() => setFixing(f.id)}>
              <PencilSimple size={20} aria-hidden="true" />
              {r.numbers.fix}
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-1.5 px-4 pb-2.5 empty:hidden">
        {row.flagged && !confirmed && f.reason && (!(row.pay || row.ask) || asking) && <p className="text-small font-medium text-check">{plainReason(f.reason)}</p>}
        {removed && <p className="text-small text-ink-secondary">{r.numbers.removedNote}</p>}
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
                <span key={v} className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                  <span className="num text-[17px] font-semibold leading-7 text-ink">{showValue("payment.amount", v, ctx.country, ctx.tz)}</span>
                  <span data-choice-from className="text-small font-normal text-ink-secondary [overflow-wrap:anywhere]">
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
          // on the flagged wash an editor sits on the surface (its help text and border keep AA in dark)
          <div className="rounded-control bg-surface p-3">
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
          <div className={cn(row.flagged && !confirmed && "rounded-control bg-surface p-3")}>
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
  // the rows in a framed grid, 1 px gaps as the rules between them; on wide screens two columns: flagged rows (with
  // their reason) and long values (a UPI ID never breaks) take a whole row, the rest pair up, and an odd one out
  // takes the last row
  const list = (xs: NumberRow[], cols = true) => {
    const long = (x: NumberRow) => x.flagged || !!x.pay || !!x.ask || displayValue(x.field, ctx.country, ctx.tz).length > 20;
    const pairs = xs.filter((x) => !long(x));
    const order = cols ? [...xs.filter((x) => x.flagged), ...pairs, ...xs.filter((x) => long(x) && !x.flagged)] : xs;
    const last = pairs.length % 2 ? pairs.at(-1) : undefined;
    return (
      <ul className={cn("grid gap-px overflow-hidden rounded-panel border border-line bg-line", cols && "xl:grid-cols-2")}>
        {order.map((x) => line(x, cols && (long(x) || x === last)))}
      </ul>
    );
  };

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
      <CheckCircle size={20} aria-hidden="true" />
      {allFromReceipt ? r.numbers.confirm : r.numbers.confirmMixed}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-ink-secondary">{fromChat ? r.numbers.leadMixed : allFromReceipt ? r.numbers.lead : r.numbers.leadFlagged}</p>
      {gaps.map((m) => (
        <p key={m.key} data-receipt-gap={m.kind} className="flex items-start gap-2 rounded-control border border-check/50 bg-check-wash px-3 py-2.5 text-small text-ink">
          <Warning size={20} aria-hidden="true" className="mt-0.5 text-check" />
          <span>{gapLine(m, ctx.country, ctx.tz)}</span>
        </p>
      ))}
      <div className={cn("grid items-start gap-5", shownSrc && "lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]")}>
        {shownSrc && (
          // desktop: the receipt beside the list, the chosen row's number ringed
          <div className="sticky top-28 hidden lg:block">
            <ReceiptWhole slot={ctx.receipts.find((s) => s.fileId === shownSrc.fileId)} url={ctx.urls.get(shownSrc.fileId)} rings={boxes.map((x) => ({ id: x.field.id, bbox: (x.field.source as { bbox?: Bbox }).bbox, on: x.field.id === sel?.field.id }))} />
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4">
          {transfers.length > 0 && (
            <div className="grid gap-4 xl:grid-cols-2">
              {transfers.map((g) => (
                <div key={g.title} className="flex min-w-0 flex-col gap-2">
                  <h3 className="text-small font-semibold text-ink-secondary">{g.title}</h3>
                  {/* a transfer's few rows stay one column, side by side with the other transfer */}
                  {list(g.rows, false)}
                </div>
              ))}
            </div>
          )}
          {rest.length > 0 && (
            <div className="flex flex-col gap-2">
              {transfers.length > 0 && <h3 className="text-small font-semibold text-ink-secondary">{r.paidTo}</h3>}
              {list(flaggedFirst(rest))}
            </div>
          )}
          {saved && !done && (
            <p role="status" className="text-small text-info">
              {r.numbers.afterFix}
            </p>
          )}
          {done ? (
            <Button variant="ghost" className="-ml-3 self-start px-3" aria-label={r.numbers.undoLabel} onClick={onUndo}>
              {r.numbers.undo}
            </Button>
          ) : (
            // phones: the primary stays on the screen while the beat is (U6 item 2)
            <StickyAnswer>{confirmButton("w-full")}</StickyAnswer>
          )}
          {!done && (
            // the open beat's one next thing to do: the filled primary (UI gate 2, M8); on phones it is the sticky one above
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              {confirmButton("w-full max-md:hidden sm:w-auto")}
              <Button variant="ghost" className="w-full px-3 sm:w-auto" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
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

/** The whole receipt with a ring per number (the chosen one strong). Desktop only. */
function ReceiptWhole({ slot, url, rings }: { slot: ReceiptSlot | undefined; url: string | undefined; rings: Array<{ id: string; bbox?: Bbox; on: boolean }> }) {
  if (!slot || !url) return null;
  const pad = 6;
  return (
    <div className="relative overflow-hidden rounded-panel border border-line bg-white">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised */}
      <img src={url} alt={r.pane.imageAlt} className="block h-auto w-full" />
      {rings
        .filter((x) => x.bbox)
        .map((x) => (
          <span
            key={x.id}
            aria-hidden="true"
            className={cn("pointer-events-none absolute rounded-[6px] transition-[outline-color,background-color] duration-150", x.on ? "bg-accent/20 outline-[3px] outline-accent-ink [outline-style:solid]" : "outline-1 outline-line-strong/60 [outline-style:dashed]")}
            style={{
              left: `${((x.bbox!.x0 - pad) / slot.width) * 100}%`,
              top: `${((x.bbox!.y0 - pad) / slot.height) * 100}%`,
              width: `${((x.bbox!.x1 - x.bbox!.x0 + 2 * pad) / slot.width) * 100}%`,
              height: `${((x.bbox!.y1 - x.bbox!.y0 + 2 * pad) / slot.height) * 100}%`,
            }}
          />
        ))}
    </div>
  );
}
