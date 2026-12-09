"use client";
// Beat 2, "These match your receipt": the numbers read from the receipt (and the payee it names), confirmed as a
// group. Flagged rows come first, each with its reason; on wide screens the receipt sits beside the list (the chosen
// row's number ringed) and the rows run in two columns, each transfer its own small group.
import { useState } from "react";
import { Chats, Check, CheckCircle, FileMagnifyingGlass, PencilSimple, Receipt, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ReceiptSlot } from "@/lib/case/data";
import type { Bbox } from "@/lib/ocr/receipt";
import { LOOKALIKE_REASON } from "@/lib/review/buildFields";
import type { NumberRow } from "@/lib/review/beats";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { IconAction, labelOf, sourceRef, valueClass, type BeatCtx } from "./Beats";
import { InlineEdit, displayValue } from "./FieldEdit";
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
}: {
  rows: NumberRow[];
  /** every row is from the receipt and none is flagged: "These match your receipt" */
  allFromReceipt: boolean;
  done: boolean;
  ctx: BeatCtx;
  onConfirm: () => void;
  onUndo: () => void;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [fixing, setFixing] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // transfers in their own small groups when there are several (Indonesia: one per receipt)
  const pays = [...new Set(rows.filter((x) => x.field.payIdx !== undefined).map((x) => x.field.payIdx!))];
  const transfers = pays.length > 1 ? pays.map((p, i) => ({ title: fmt(r.transfer, { n: i + 1 }), rows: flaggedFirst(rows.filter((x) => x.field.payIdx === p)) })) : [];
  const rest = pays.length > 1 ? rows.filter((x) => x.field.payIdx === undefined) : rows;
  // nothing is chosen until the user asks for a row's source: then its number is ringed on the receipt
  const sel = rows.find((x) => x.field.id === selected);
  const first = rows.find((x) => x.field.source.kind === "receipt");
  const shownSrc = (sel?.field.source.kind === "receipt" ? sel.field.source : first?.field.source) as { kind: "receipt"; fileId: string } | undefined;
  const boxes = rows.filter((x) => x.field.source.kind === "receipt" && shownSrc && (x.field.source as { fileId: string }).fileId === shownSrc.fileId);

  const line = (row: NumberRow, cols = true) => {
    const f = row.field;
    const empty = !f.value.trim();
    const confirmed = done && !empty;
    const on = sel?.field.id === f.id;
    return (
      <li
        key={f.id}
        data-field={f.id}
        className={cn(
          "flex min-w-0 flex-col gap-1.5 border-b border-line px-4 py-2.5 transition-colors duration-150",
          cols && "xl:odd:border-r",
          row.flagged && !confirmed ? "bg-check-wash" : "bg-surface",
          // the row whose source is shown: an accent bar (a fill would read as flagged)
          on && "lg:shadow-[inset_4px_0_0_var(--accent-ink)]",
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-secondary">
              {labelOf(f, ctx.country)}
              {!empty && (confirmed || row.edited || row.filled || !allFromReceipt) && originChip(row, confirmed)}
            </span>
            {!empty && <span className={cn("min-w-0 text-[17px] font-semibold leading-7 text-ink", valueClass(f.key, f.value))}>{displayValue(f, ctx.country, ctx.tz)}</span>}
          </div>
          {!empty && fixing !== f.id && (
            <div className="-mr-3 flex shrink-0 sm:-mr-2">
              <span className="hidden lg:contents">
                <IconAction label={fmt(r.seeSourceLabel, { label: labelOf(f, ctx.country) })} text={r.seeSource} textClass="hidden lg:inline xl:hidden" onClick={() => onSelect(f.id)}>
                  <FileMagnifyingGlass size={20} aria-hidden="true" className={cn(on && "text-accent-ink")} />
                </IconAction>
              </span>
              <span className="contents lg:hidden">
                <IconAction label={fmt(r.seeSourceLabel, { label: labelOf(f, ctx.country) })} onClick={() => ctx.see(sourceRef(f, ctx))}>
                  <FileMagnifyingGlass size={20} aria-hidden="true" />
                </IconAction>
              </span>
              <IconAction label={fmt(r.numbers.fixLabel, { label: labelOf(f, ctx.country) })} text={r.numbers.fix} textClass="hidden lg:inline xl:hidden" onClick={() => setFixing(f.id)}>
                <PencilSimple size={20} aria-hidden="true" />
              </IconAction>
            </div>
          )}
        </div>
        {row.flagged && !confirmed && f.reason && <p className="text-small font-medium text-check">{plainReason(f.reason)}</p>}
        {(empty || fixing === f.id) && (
          <InlineEdit
            f={f}
            initial={f.key === "victim.bank" ? "" : displayValue(f, ctx.country, ctx.tz)}
            label={f.key === "victim.bank" ? r.bank.add : undefined}
            placeholder={f.key === "victim.bank" ? r.bank.placeholder : undefined}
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
        )}
      </li>
    );
  };
  // a two-column list: the last row (or the last two, side by side) carries no bottom border inside the frame
  const list = (xs: NumberRow[]) => (
    <ul className="grid overflow-hidden rounded-panel border border-line xl:grid-cols-2 [&>li:last-child]:border-b-0 xl:[&>li:nth-last-child(2):nth-child(odd)]:border-b-0">
      {xs.map((x) => line(x))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-ink-secondary">{allFromReceipt ? r.numbers.lead : r.numbers.leadMixed}</p>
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
                  <ul className="flex flex-col overflow-hidden rounded-panel border border-line [&>li:last-child]:border-b-0">{g.rows.map((x) => line(x, false))}</ul>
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
            <Button
              variant="secondary"
              size="lg"
              className="w-full border-accent-ink/40 sm:w-auto sm:self-start"
              onClick={() => {
                setSaved(false);
                onConfirm();
              }}
            >
              <CheckCircle size={20} aria-hidden="true" />
              {allFromReceipt ? r.numbers.confirm : r.numbers.confirmMixed}
            </Button>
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
