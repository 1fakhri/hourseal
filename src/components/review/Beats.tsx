"use client";
// The Check screen's three beats (see src/lib/review/beats.ts): the mismatch decision, the numbers from the receipt
// and who you paid. One beat is open at a time; a finished beat folds to one line the user can reopen.
import { useState, type ReactNode } from "react";
import { Chats, Check, CheckCircle, Eye, PencilSimple, Receipt, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { CountryCode } from "@/lib/checks/crossChecks";
import type { ReceiptSlot } from "@/lib/case/data";
import type { Bbox } from "@/lib/ocr/receipt";
import { formatClock } from "@/lib/case/format";
import type { ReviewField, ReviewSource } from "@/lib/review/buildFields";
import type { BeatId, Beats, MismatchItem, NumberRow, SuspectChoice, SuspectRow, Use } from "@/lib/review/beats";
import type { SourceRef } from "@/components/case/SourcePane";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { InlineEdit, MONO, displayValue, showValue } from "./FieldEdit";
import { ChatBubble, Chip, ReceiptCrop } from "./Sources";

const r = t.review;

export type BeatCtx = {
  country: CountryCode;
  tz: string;
  byId: Map<string, ChatMessage>;
  /** the chat's sender the user said is them (or the person they help); "" when they did not say */
  victim: string;
  receipts: ReceiptSlot[];
  urls: Map<string, string>;
  /** "See source" for a field */
  see: (ref: SourceRef) => void;
  /** the inline editor's save: null when saved, else the error */
  edit: (f: ReviewField, raw: string) => string | null;
};

/** A field's label in the case's country's terms (Indonesia has no UTR). */
export const labelOf = (f: Pick<ReviewField, "key" | "label">, country: CountryCode) => (country === "id" && f.key === "payment.ref" ? r.refId : f.label);

const sourceRef = (f: ReviewField, ctx: BeatCtx): SourceRef => ({ id: f.id, label: labelOf(f, ctx.country), source: f.source, value: f.value, display: displayValue(f, ctx.country, ctx.tz) });

/** The step indicator inside Check: "1 Mismatch · 2 Numbers · 3 Who you paid" (not interactive). */
export function BeatSteps({ steps, open }: { steps: Beats["steps"]; open: BeatId | null }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <nav aria-label={r.stepsLabel} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      <ol className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-2">
        {steps.map((s, i) => {
          const st = s.done ? "done" : s.id === open ? "current" : "upcoming";
          return (
            <li key={s.id} className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2" aria-current={st === "current" ? "step" : undefined}>
              {i > 0 && <span aria-hidden="true" className="hidden h-px w-6 bg-line-strong/60 sm:block" />}
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full border-2 text-caption font-semibold",
                  st === "done" && "border-ok bg-ok-wash text-ok",
                  st === "current" && "border-accent-ink bg-accent-wash text-accent-ink",
                  st === "upcoming" && "border-line-strong bg-surface text-ink-secondary",
                )}
              >
                {st === "done" ? <Check size={14} weight="bold" /> : <span className="mono">{i + 1}</span>}
              </span>
              <span className={cn("text-small", st === "upcoming" ? "text-ink-secondary" : "font-medium text-ink")}>
                {r.steps[s.id]}
                <span className="sr-only">, {r.stepState[st]}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-caption text-ink-secondary" aria-live="polite">
        {fmt(r.stepsDone, { done, total: steps.length })}
      </p>
    </nav>
  );
}

type ShellState = "open" | "done" | "upcoming";

/** One beat: open with its body, or folded to a header line (done: its summary and Change; upcoming: Next). */
export function BeatShell({
  id,
  n,
  title,
  aside,
  state,
  summary,
  keepSummary = true,
  onOpen,
  tone = "neutral",
  children,
}: {
  id: BeatId;
  n: number;
  title: string;
  aside?: ReactNode;
  state: ShellState;
  summary?: ReactNode;
  /** phones: the summary line stays under a folded beat (else only the title and Change show while another beat is open) */
  keepSummary?: boolean;
  onOpen: () => void;
  tone?: "neutral" | "hero";
  children: ReactNode;
}) {
  const head = `beat-${id}-title`;
  return (
    <section
      id={`beat-${id}`}
      aria-labelledby={head}
      data-beat={id}
      data-state={state}
      className={cn(
        "gh-fill scroll-mt-28 rounded-panel border bg-surface",
        state === "open" ? (tone === "hero" ? "border-mismatch/35 p-4 md:p-6" : "border-line p-4 md:p-6") : "border-line px-4 py-2.5 md:px-6",
      )}
    >
      <div className={cn("flex items-center justify-between gap-3", state === "open" && "mb-4")}>
        <div className="flex min-w-0 items-center gap-3 md:shrink-0">
          <span
            aria-hidden="true"
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-full text-small font-semibold",
              state === "done" ? "bg-ok-wash text-ok" : state === "open" ? "bg-accent-wash text-accent-ink" : "bg-subtle text-ink-secondary",
            )}
          >
            {state === "done" ? <Check size={16} weight="bold" /> : <span className="mono">{n}</span>}
          </span>
          <h2 id={head} className={cn("min-w-0", state !== "open" && "text-[17px] leading-[26px]", state === "upcoming" && "font-medium text-ink-secondary")}>
            {title}
          </h2>
          {state === "open" && aside}
        </div>
        {/* desktop: a finished beat is one line, its summary beside the title */}
        {state === "done" && summary && <div className="hidden min-w-0 flex-1 md:block">{summary}</div>}
        {state === "done" && (
          <Button variant="ghost" className="-mr-2 shrink-0 px-3" aria-label={`${r.beat.change}: ${title}`} onClick={onOpen}>
            {r.beat.change}
          </Button>
        )}
        {state === "upcoming" && (
          <Button variant="ghost" className="-mr-2 shrink-0 px-3 text-ink-secondary" aria-label={`${r.beat.next}: ${title}`} onClick={onOpen}>
            {r.beat.next}
          </Button>
        )}
      </div>
      {state === "done" && summary && <div className={cn("mt-1 pb-1 sm:pl-11 md:hidden", !keepSummary && "hidden")}>{summary}</div>}
      {state === "open" && children}
    </section>
  );
}

/** A summary line in one colour: what the user decided. */
export function DoneLine({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-small font-medium text-ok">
      <CheckCircle size={20} aria-hidden="true" className="mt-px shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// ---- beat 1: one thing doesn't match ----

const show = (m: Pick<MismatchItem, "field">, value: string, ctx: BeatCtx) => {
  if (m.field.key === "payment.time") return formatClock(value, ctx.tz);
  return showValue(m.field.key, value, ctx.country, ctx.tz);
};

export function resolvedText(m: MismatchItem, ctx: BeatCtx): string {
  const use = m.chosen ?? "receipt";
  const used = show(m, m[use].value, ctx);
  const other = show(m, m[use === "receipt" ? "chat" : "receipt"].value, ctx);
  return fmt(use === "receipt" ? r.mismatch.resolvedReceipt : r.mismatch.resolvedChat, { used, other });
}

export function MismatchBody({
  items,
  ctx,
  onChoose,
  onClear,
}: {
  items: MismatchItem[];
  ctx: BeatCtx;
  onChoose: (m: MismatchItem, use: Use) => void;
  onClear: (m: MismatchItem) => void;
}) {
  const [fixing, setFixing] = useState<string | null>(null);
  const resolved = items.filter((m) => m.chosen);
  const current = items.find((m) => !m.chosen);
  const many = items.length > 1;
  return (
    <div className="flex flex-col gap-5">
      {resolved.length > 0 && (
        <ul className="flex flex-col gap-2">
          {resolved.map((m) => (
            <li key={m.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control bg-ok-wash px-3 py-1.5">
              <DoneLine>{resolvedText(m, ctx)}</DoneLine>
              <Button variant="ghost" className="-mr-1 px-3" aria-label={fmt(r.mismatch.changeLabel, { what: r.mismatch.what[m.kind] })} onClick={() => onClear(m)}>
                {r.mismatch.change}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {current && (
        <div key={current.key} className="gh-fill flex flex-col gap-4" data-mismatch={current.kind}>
          <div className="flex flex-col gap-1">
            {many && (
              <p className="text-caption font-semibold uppercase tracking-[0.04em] text-mismatch">
                {fmt(r.mismatch.counter, { i: items.indexOf(current) + 1, n: items.length })}
              </p>
            )}
            <p className="text-[19px] font-semibold leading-7 text-ink md:text-[20px]">
              {fmt(mismatchSentence(current, ctx), { receipt: show(current, current.receipt.value, ctx), chat: show(current, current.chat.value, ctx) })}
            </p>
            <p className="text-small text-ink-secondary">{r.mismatch.lead}</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2 md:gap-4">
            <Side
              icon={<Receipt size={20} aria-hidden="true" />}
              title={r.mismatch.receiptSide}
              value={show(current, current.receipt.value, ctx)}
              mono={MONO.has(current.field.key)}
              note={current.kind === "amount" && /₹ sign/.test([current.field.reason, ...(current.field.notes ?? [])].join(" ")) ? r.mismatch.hardToRead : undefined}
              action={
                <Button variant="secondary" className="w-full border-line-strong font-semibold" onClick={() => onChoose(current, "receipt")}>
                  {fmt(r.mismatch.useReceipt, { value: show(current, current.receipt.value, ctx) })}
                </Button>
              }
            >
              <SourceVisual src={current.receipt.source} value={current.receipt.value} ctx={ctx} />
            </Side>
            <Side
              icon={<Chats size={20} aria-hidden="true" />}
              title={r.mismatch.chatSide}
              value={show(current, current.chat.value, ctx)}
              mono={MONO.has(current.field.key)}
              action={
                <Button variant="secondary" className="w-full border-line-strong font-semibold" onClick={() => onChoose(current, "chat")}>
                  {fmt(r.mismatch.useChat, { value: show(current, current.chat.value, ctx) })}
                </Button>
              }
            >
              <SourceVisual src={current.chat.source} value={current.chat.value} ctx={ctx} />
            </Side>
          </div>
          {fixing === current.key ? (
            <InlineEdit
              f={current.field}
              initial={show(current, current.receipt.value, ctx)}
              onSave={(raw) => {
                const err = ctx.edit(current.field, raw);
                if (!err) setFixing(null);
                return err;
              }}
              onCancel={() => setFixing(null)}
            />
          ) : (
            <Button variant="ghost" className="-ml-3 self-start px-3" onClick={() => setFixing(current.key)}>
              <PencilSimple size={20} aria-hidden="true" />
              {r.mismatch.neither}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The mismatch in plain words: for an amount, who in the chat said it (you sent it, or you were asked for it). */
function mismatchSentence(m: MismatchItem, ctx: BeatCtx): string {
  if (m.kind !== "amount") return r.mismatch[m.kind];
  const src = m.chat.source;
  const msg = src.kind === "chat" ? ctx.byId.get(src.messageId) : undefined;
  if (!msg || !ctx.victim) return r.mismatch.amountPlain;
  return msg.sender === ctx.victim ? r.mismatch.amountSaid : r.mismatch.amount;
}

function Side({ icon, title, value, mono, note, action, children }: { icon: ReactNode; title: string; value: string; mono: boolean; note?: string; action: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-panel border border-line bg-subtle/50 p-3 md:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="flex items-center gap-2 text-small font-semibold text-ink-secondary">
          {icon}
          {title}
        </p>
        <p className={cn("text-[19px] font-semibold leading-7 text-ink", mono && "mono")}>{value}</p>
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
      {note && <p className="text-small text-ink-secondary">{note}</p>}
      {action}
    </div>
  );
}

function SourceVisual({ src, value, ctx }: { src: ReviewSource; value: string; ctx: BeatCtx }) {
  if (src.kind === "receipt") {
    return <ReceiptCrop slot={ctx.receipts.find((s) => s.fileId === src.fileId)} url={ctx.urls.get(src.fileId)} bbox={src.bbox} />;
  }
  if (src.kind === "chat") {
    // context: the nearest earlier message with words in it (not a "<Media omitted>" line), at most 3 back
    const ids = [...ctx.byId.keys()];
    const at = ids.indexOf(src.messageId);
    const prev = ids
      .slice(Math.max(0, at - 3), Math.max(0, at))
      .reverse()
      .map((i) => ctx.byId.get(i)!)
      .find((m) => !m.system && !/^\s*<[^>]*omitted>\s*$/i.test(m.text) && m.text.trim().length > 8);
    return <ChatBubble m={ctx.byId.get(src.messageId)} before={prev} value={value} tz={ctx.tz} />;
  }
  return <p className="text-small text-ink-secondary">{r.pane.none}</p>;
}

// ---- beat 2: these match your receipt ----

function originChip(row: Pick<NumberRow, "field" | "filled" | "edited">, confirmed: boolean) {
  if (confirmed) return <Chip tone="ok" icon={<Check size={14} weight="bold" aria-hidden="true" />}>{r.numbers.confirmedBy}</Chip>;
  if (row.edited) return <Chip tone="info" icon={<PencilSimple size={14} aria-hidden="true" />}>{r.numbers.edited}</Chip>;
  const s = row.field.source.kind;
  if (s === "receipt") return <Chip icon={<Receipt size={14} aria-hidden="true" />}>{row.filled ? r.numbers.filled : r.numbers.read}</Chip>;
  if (s === "chat") return <Chip icon={<Chats size={14} aria-hidden="true" />}>{r.numbers.chat}</Chip>;
  return <Chip icon={<UserCircle size={14} aria-hidden="true" />}>{r.numbers.user}</Chip>;
}

/** The OCR's own doubt, said plainly. */
const plainReason = (reason: string) => (/₹ sign/.test(reason) ? r.mismatch.hardToRead : reason);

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
  const groups: Array<{ title?: string; rows: NumberRow[] }> = [];
  if (pays.length > 1) {
    pays.forEach((p, i) => groups.push({ title: fmt(r.transfer, { n: i + 1 }), rows: rows.filter((x) => x.field.payIdx === p) }));
    groups.push({ title: r.paidTo, rows: rows.filter((x) => x.field.payIdx === undefined) });
  } else groups.push({ rows });
  const sel = rows.find((x) => x.field.id === selected) ?? rows.find((x) => x.field.source.kind === "receipt");
  const selSrc = sel?.field.source.kind === "receipt" ? sel.field.source : undefined;
  const boxes = rows.filter((x) => x.field.source.kind === "receipt" && selSrc && (x.field.source as { fileId: string }).fileId === selSrc.fileId);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-ink-secondary">{allFromReceipt ? r.numbers.lead : r.numbers.leadMixed}</p>
      <div className={cn("grid items-start gap-5", selSrc && "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
        {selSrc && (
          // desktop: the receipt beside the list, the chosen row's number ringed
          <div className="sticky top-28 hidden lg:block">
            <ReceiptWhole slot={ctx.receipts.find((s) => s.fileId === selSrc.fileId)} url={ctx.urls.get(selSrc.fileId)} rings={boxes.map((x) => ({ id: x.field.id, bbox: (x.field.source as { bbox?: Bbox }).bbox, on: x.field.id === sel?.field.id }))} />
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4">
          {groups
            .filter((g) => g.rows.length)
            .map((g, gi) => (
              <div key={gi} className="flex flex-col gap-2">
                {g.title && <h3 className="text-small font-semibold text-ink-secondary">{g.title}</h3>}
                <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-panel border border-line">
                  {g.rows.map((row) => {
                    const f = row.field;
                    const empty = !f.value.trim();
                    const confirmed = done && !empty;
                    return (
                      <li
                        key={f.id}
                        data-field={f.id}
                        className={cn("flex flex-col gap-1.5 px-4 py-2.5 transition-colors duration-150", row.flagged && !confirmed ? "bg-check-wash" : "bg-surface", sel?.field.id === f.id && "lg:bg-accent-wash")}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 flex-col">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-secondary">
                              {labelOf(f, ctx.country)}
                              {!empty && (confirmed || row.edited || row.filled || !allFromReceipt) && originChip(row, confirmed)}
                            </span>
                            {!empty && (
                              <span className={cn("min-w-0 text-[17px] font-semibold leading-7 text-ink", MONO.has(f.key) && (f.value.includes("@") ? "font-mono tabular-nums [overflow-wrap:anywhere]" : "mono"))}>
                                {displayValue(f, ctx.country, ctx.tz)}
                              </span>
                            )}
                          </div>
                          {!empty && fixing !== f.id && (
                            <div className="-mr-3 flex shrink-0 sm:-mr-2">
                              <span className="hidden lg:contents">
                                <Button variant="ghost" className="px-3" aria-pressed={sel?.field.id === f.id} aria-label={fmt(r.seeSourceLabel, { label: labelOf(f, ctx.country) })} onClick={() => onSelect(f.id)}>
                                  {r.seeSource}
                                </Button>
                              </span>
                              <span className="contents lg:hidden">
                                <IconAction label={fmt(r.seeSourceLabel, { label: labelOf(f, ctx.country) })} onClick={() => ctx.see(sourceRef(f, ctx))}>
                                  <Eye size={20} aria-hidden="true" />
                                </IconAction>
                              </span>
                              <IconAction label={fmt(r.numbers.fixLabel, { label: labelOf(f, ctx.country) })} text={r.numbers.fix} onClick={() => setFixing(f.id)}>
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
                  })}
                </ul>
              </div>
            ))}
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

// ---- beat 3: who did you pay? ----

export function SuspectsBody({
  rows,
  ctx,
  onChoose,
  onConfirmRest,
}: {
  rows: SuspectRow[];
  ctx: BeatCtx;
  onChoose: (row: SuspectRow, c: SuspectChoice) => void;
  onConfirmRest: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const check = rows.filter((x) => x.check);
  const rest = rows.filter((x) => !x.check);
  const restOpen = rest.filter((x) => x.choice === null).length;
  const restNo = rest.filter((x) => x.choice === "not").length;
  return (
    <div className="flex flex-col gap-5">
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
      {rest.length > 0 && (
        <div className="flex flex-col gap-2">
          {check.length > 0 && <h3 className="text-small font-semibold text-ink-secondary">{r.suspects.restTitle}</h3>}
          {changing ? (
            // "Change one": every row with its own choice, so the user can say any of them is not the scammer's
            <>
              <ul className="flex flex-col gap-2">
                {rest.map((row) => (
                  <SuspectLine key={row.key} row={row} ctx={ctx} onChoose={onChoose} />
                ))}
              </ul>
              <Button variant="ghost" className="-ml-3 self-start px-3" aria-expanded onClick={() => setChanging(false)}>
                {r.suspects.doneChanging}
              </Button>
            </>
          ) : (
            // the rows nobody was unsure about: a short read-only list behind one answer
            <div className="overflow-hidden rounded-panel border border-line bg-surface">
              <ul className="grid md:grid-cols-2">
                {rest.map((row) => (
                  <CompactLine key={row.key} row={row} ctx={ctx} />
                ))}
              </ul>
              <div className="-mt-px flex flex-col gap-2 border-t border-line bg-subtle/40 p-3 sm:flex-row sm:items-center md:px-4">
                {restOpen > 0 ? (
                  <Button variant="secondary" size="lg" className="w-full border-accent-ink/40 sm:w-auto" onClick={onConfirmRest}>
                    <CheckCircle size={20} aria-hidden="true" />
                    {r.suspects.confirmRest}
                  </Button>
                ) : (
                  <DoneLine>{restNo ? fmt(r.suspects.summary, { yes: rest.length - restNo, no: restNo }) : fmt(r.suspects.summaryAll, { yes: rest.length })}</DoneLine>
                )}
                <Button variant="ghost" className="w-full sm:ml-auto sm:w-auto" aria-expanded={false} onClick={() => setChanging(true)}>
                  {r.suspects.changeOne}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A suggested row in the short list: the value, what it is and where it was seen; the user's answer once given. */
function CompactLine({ row, ctx }: { row: SuspectRow; ctx: BeatCtx }) {
  const f = row.field;
  const not = row.choice === "not";
  return (
    <li data-suspect={row.key} data-choice={row.choice ?? "none"} className="flex min-w-0 flex-col border-b border-line px-4 py-2 md:odd:border-r">
      <span className="flex items-center justify-between gap-2">
        <span className={cn("min-w-0 text-[17px] font-semibold leading-7", not ? "text-ink-secondary line-through decoration-1" : "text-ink", MONO.has(f.key) && (f.value.includes("@") ? "font-mono tabular-nums [overflow-wrap:anywhere]" : "mono"))}>
          {displayValue(f, ctx.country, ctx.tz)}
        </span>
        {row.choice === "scammer" && <Check size={16} weight="bold" aria-label={r.suspects.scammer} className="shrink-0 text-ok" />}
      </span>
      <span className="text-caption text-ink-secondary">
        {labelOf(f, ctx.country)} · {seenText(f, ctx)}
        {not && <span className="font-medium"> · {r.suspects.not}</span>}
      </span>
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

function SuspectLine({ row, ctx, onChoose }: { row: SuspectRow; ctx: BeatCtx; onChoose: (row: SuspectRow, c: SuspectChoice) => void }) {
  const [fixing, setFixing] = useState(false);
  const f = row.field;
  const value = displayValue(f, ctx.country, ctx.tz);
  const not = row.choice === "not";
  const ask = row.check && row.choice === null;
  return (
    <li
      data-suspect={row.key}
      data-choice={row.choice ?? "none"}
      className={cn("flex flex-col gap-2 rounded-panel border px-4 py-2.5 transition-colors duration-150", ask ? "border-check/40 bg-check-wash" : "border-line bg-surface")}
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-x-2 text-small text-ink-secondary">
            {labelOf(f, ctx.country)}
            <span aria-hidden="true">·</span>
            <span>{seenText(f, ctx)}</span>
          </span>
          <div className="flex items-center justify-between gap-2">
            <span className={cn("min-w-0 text-[17px] font-semibold leading-7", not ? "text-ink-secondary line-through decoration-1" : "text-ink", MONO.has(f.key) && (f.value.includes("@") ? "font-mono tabular-nums [overflow-wrap:anywhere]" : "mono"))}>{value}</span>
            {/* phone: the two quiet actions as icons beside the value (48 px each) */}
            <span className="-mr-3 flex shrink-0 md:hidden">
              <IconAction label={fmt(r.seeSourceLabel, { label: labelOf(f, ctx.country) })} onClick={() => ctx.see(sourceRef(f, ctx))}>
                <Eye size={20} aria-hidden="true" />
              </IconAction>
              {!not && !fixing && (
                <IconAction label={fmt(r.numbers.fixLabel, { label: labelOf(f, ctx.country) })} onClick={() => setFixing(true)}>
                  <PencilSimple size={20} aria-hidden="true" />
                </IconAction>
              )}
            </span>
          </div>
          {row.question && row.choice === null && (
            <p className="text-small font-medium text-ink">
              {ask && <span className="mr-2 inline-flex items-center rounded-full bg-surface px-2 py-px align-[1px] text-caption font-semibold text-check">{r.suspects.check}</span>}
              {row.question}
            </p>
          )}
          {not && <p className="text-small text-ink-secondary">{r.suspects.notNote}</p>}
        </div>
        <div className="flex items-center gap-1">
          <div className="hidden shrink-0 md:flex">
            <IconAction label={fmt(r.seeSourceLabel, { label: labelOf(f, ctx.country) })} onClick={() => ctx.see(sourceRef(f, ctx))}>
              <Eye size={20} aria-hidden="true" />
            </IconAction>
            {!not && !fixing && (
              <IconAction label={fmt(r.numbers.fixLabel, { label: labelOf(f, ctx.country) })} onClick={() => setFixing(true)}>
                <PencilSimple size={20} aria-hidden="true" />
              </IconAction>
            )}
          </div>
          <Choice row={row} value={value} onChoose={onChoose} />
        </div>
      </div>
      {fixing && (
        <InlineEdit
          f={f}
          initial={value}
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

/** A quiet action as an icon: a 48 px target, named for screen readers and shown as a tooltip. */
function IconAction({ label, onClick, children, text }: { label: string; onClick: () => void; children: ReactNode; text?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control px-3 text-[17px] font-medium text-accent-ink transition-colors duration-150 hover:bg-accent-wash active:scale-[0.98]"
    >
      {children}
      {text && <span className="hidden lg:inline">{text}</span>}
    </button>
  );
}

/** Scammer's | Not the scammer's: two 48 px toggles (aria-pressed); a suggestion is a hint, never a choice. */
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
          "relative inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 text-small font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
          on ? (c === "scammer" ? "bg-ink text-paper" : "bg-surface text-ink shadow-[0_0_0_2px_var(--ink)]") : "text-ink-secondary hover:bg-surface hover:text-ink",
          hint && "text-ink shadow-[inset_0_0_0_1px_var(--border-strong)]",
        )}
      >
        {on && <Check size={16} weight="bold" aria-hidden="true" />}
        {label}
        {hint && <span aria-hidden="true" className="absolute -top-2 right-1.5 rounded-full border border-accent/60 bg-accent-wash px-1.5 text-[12px] font-semibold leading-4 text-accent-ink">{r.suspects.likely}</span>}
      </button>
    );
  };
  return (
    <div role="group" aria-label={fmt(r.suspects.choiceLabel, { value })} className="flex w-full shrink-0 gap-1 rounded-control border border-line bg-subtle p-1 md:w-[310px]">
      {opt("scammer", r.suspects.scammer)}
      {opt("not", r.suspects.not)}
    </div>
  );
}

