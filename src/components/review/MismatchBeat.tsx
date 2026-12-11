"use client";
// Beat 1, "One thing doesn't match": each payment number the receipt and the chat disagree on, both sides side by
// side (the receipt crop and the chat bubble, the value ringed in each), and a choice. A value the user types
// ("Neither is right") is theirs: it settles the mismatch in one step and is never called the receipt's.
import { useState, type ReactNode } from "react";
import { Chats, PencilSimple, Receipt, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatClock, formatDay, formatDayTime } from "@/lib/case/format";
import { LOOKALIKE_REASON, type ReviewSource } from "@/lib/review/buildFields";
import { choiceWording, type ChoiceWording, type MismatchItem, type Use } from "@/lib/review/beats";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { DoneLine, Nowrap, fmtNodes, labelOf, type BeatCtx } from "./Beats";
import { InlineEdit, MONO, showValue } from "./FieldEdit";
import { ChatBubble, ReceiptCrop } from "./Sources";

const r = t.review;

/** A side's value as the sentence shows it. A time shows its day too when the two sides fall on different days. */
function show(m: Pick<MismatchItem, "field" | "receipt" | "chat">, value: string, ctx: BeatCtx): string {
  if (m.field.key === "payment.time") {
    const sameDay = formatDay(m.receipt.value, ctx.tz) === formatDay(m.chat.value, ctx.tz);
    return sameDay ? formatClock(value, ctx.tz) : formatDayTime(value, ctx.tz);
  }
  return showValue(m.field.key, value, ctx.country, ctx.tz);
}

const RESOLVED: Record<ChoiceWording, string> = {
  receipt: r.mismatch.resolvedReceipt,
  chat: r.mismatch.resolvedChat,
  typedOverChat: r.mismatch.resolvedTyped,
  typedOverReceipt: r.mismatch.resolvedTypedReceipt,
  receiptOverTyped: r.mismatch.resolvedReceiptOverTyped,
  chatOverTyped: r.mismatch.resolvedChatOverTyped,
};

/** "Using ₹49,999 from your receipt. The chat said ₹50,000; …", the values never broken across lines. */
export function Resolved({ m, ctx }: { m: MismatchItem; ctx: BeatCtx }) {
  const use = m.chosen ?? "receipt";
  const other: Use = use === "receipt" ? "chat" : "receipt";
  const tpl = RESOLVED[choiceWording(use, m.typed)];
  return <>{fmtNodes(tpl, { used: <Nowrap>{show(m, m[use].value, ctx)}</Nowrap>, other: <Nowrap>{show(m, m[other].value, ctx)}</Nowrap> })}</>;
}

export function MismatchBody({
  items,
  ctx,
  onChoose,
  onClear,
  onType,
}: {
  items: MismatchItem[];
  ctx: BeatCtx;
  onChoose: (m: MismatchItem, use: Use) => void;
  onClear: (m: MismatchItem) => void;
  /** "Neither is right": the typed value (null when saved, else the error) */
  onType: (m: MismatchItem, raw: string) => string | null;
}) {
  const [fixing, setFixing] = useState<string | null>(null);
  const resolved = items.filter((m) => m.chosen);
  const current = items.find((m) => !m.chosen);
  const many = items.length > 1;
  /** "Use ₹49,999 (receipt)": the answer for one side */
  const answer = (m: MismatchItem, use: Use, className?: string) => {
    const typed = m.typed === use;
    const value = show(m, m[use].value, ctx);
    const receipt = use === "receipt";
    return (
      <Button variant="secondary" className={cn("w-full border-line-strong font-semibold", className)} onClick={() => onChoose(m, use)}>
        {fmt(typed ? r.mismatch.useTyped : receipt ? r.mismatch.useReceipt : r.mismatch.useChat, { value })}
      </Button>
    );
  };
  const side = (m: MismatchItem, use: Use) => {
    const typed = m.typed === use;
    const value = show(m, m[use].value, ctx);
    const receipt = use === "receipt";
    const doubt = receipt && !typed && m.kind === "amount" && [m.field.reason, ...(m.field.notes ?? [])].includes(LOOKALIKE_REASON);
    return (
      <Side
        icon={typed ? <UserCircle size={20} aria-hidden="true" /> : receipt ? <Receipt size={20} aria-hidden="true" /> : <Chats size={20} aria-hidden="true" />}
        title={typed ? r.mismatch.typedSide : receipt ? r.mismatch.receiptSide : r.mismatch.chatSide}
        value={value}
        mono={MONO.has(m.field.key)}
        note={doubt ? r.mismatch.hardToRead : undefined}
        // on a phone both answers sit together under the sentence instead (U4 item 7)
        action={<div className="max-md:hidden">{answer(m, use)}</div>}
      >
        {typed ? (
          <p className="text-small text-ink-secondary">{r.mismatch.typedNote}</p>
        ) : (
          <SourceVisual
            src={m[use].source}
            value={m[use].value}
            ctx={ctx}
            time={m.kind === "time"}
            onSee={() => ctx.see({ id: m.field.id, label: labelOf(m.field, ctx.country), source: m[use].source, value: m[use].value, display: value })}
          />
        )}
      </Side>
    );
  };
  return (
    <div className="flex flex-col gap-5">
      {resolved.length > 0 && (
        <ul className="flex flex-col gap-2">
          {resolved.map((m) => (
            <li key={m.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control bg-ok-wash px-3 py-1.5">
              <DoneLine>
                <Resolved m={m} ctx={ctx} />
              </DoneLine>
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
              {fmtNodes(mismatchSentence(current, ctx), {
                receipt: <Nowrap>{show(current, current.receipt.value, ctx)}</Nowrap>,
                chat: <Nowrap>{show(current, current.chat.value, ctx)}</Nowrap>,
              })}
            </p>
            {/* on a phone the sentence above says it: the lead is for screen readers there (B2) */}
            <p className="text-small text-ink-secondary max-md:sr-only">{current.typed ? r.mismatch.leadTyped : r.mismatch.lead}</p>
            {current.kind === "time" && <p className="text-small text-ink-secondary">{r.mismatch.timeHint}</p>}
          </div>
          {/* on a phone both answers come first, on the first screen with the two values in them (U4 item 7); the
              evidence for each follows */}
          <div data-mismatch-answers className="grid gap-2 md:hidden">
            {answer(current, "receipt")}
            {answer(current, "chat")}
          </div>
          {/* on a phone the chat's side comes first, so its ringed message is right under the answers (B2) */}
          <div className="grid gap-3 md:grid-cols-2 md:gap-4">
            <div className="flex flex-col max-md:order-2">{side(current, "receipt")}</div>
            <div className="flex flex-col max-md:order-1">{side(current, "chat")}</div>
          </div>
          {fixing === current.key ? (
            <InlineEdit
              f={current.field}
              initial={showValue(current.field.key, current.receipt.value, ctx.country, ctx.tz)}
              country={ctx.country}
              onSave={(raw) => {
                const err = onType(current, raw);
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

/**
 * The mismatch in plain words. A typed side is "You entered". For an amount, who in the chat said it: you sent it, or
 * you were asked for it ("they" when the user is helping someone).
 */
function mismatchSentence(m: MismatchItem, ctx: BeatCtx): string {
  if (m.typed) return r.mismatch.typed;
  if (m.kind !== "amount") return r.mismatch[m.kind];
  const src = m.chat.source;
  const msg = src.kind === "chat" ? ctx.byId.get(src.messageId) : undefined;
  if (!msg || !ctx.victim) return r.mismatch.amountPlain;
  const said = msg.sender === ctx.victim;
  if (ctx.family) return said ? r.mismatch.amountSaidFamily : r.mismatch.amountFamily;
  return said ? r.mismatch.amountSaid : r.mismatch.amount;
}

function Side({ icon, title, value, mono, note, action, children }: { icon: ReactNode; title: string; value: string; mono: boolean; note?: string; action: ReactNode; children: ReactNode }) {
  return (
    <div data-side className="flex flex-1 flex-col gap-3 rounded-panel border border-line bg-subtle/50 p-3 md:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="flex items-center gap-2 text-small font-semibold text-ink-secondary">
          {icon}
          {title}
        </p>
        <p className={cn("whitespace-nowrap text-[19px] font-semibold leading-7 text-ink", mono ? "mono" : "num")}>{value}</p>
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
      {note && <p className="text-small text-ink-secondary">{note}</p>}
      {action}
    </div>
  );
}

/**
 * Where a side's value came from. The receipt: three rows around the ringed one on wide screens; on a phone only the
 * ringed row, zoomed to body size, and the row opens the whole receipt in the source sheet (UI gate 2, M4).
 */
function SourceVisual({ src, value, ctx, time, onSee }: { src: ReviewSource; value: string; ctx: BeatCtx; time: boolean; onSee: () => void }) {
  if (src.kind === "receipt") {
    const slot = ctx.receipts.find((s) => s.fileId === src.fileId);
    const url = ctx.urls.get(src.fileId);
    return (
      <>
        <ReceiptCrop slot={slot} url={url} bbox={src.bbox} className="hidden md:block" />
        <button type="button" onClick={onSee} aria-label={r.mismatch.seeReceipt} className="group flex min-h-12 w-full flex-col gap-1.5 rounded-control text-left md:hidden">
          <ReceiptCrop slot={slot} url={url} bbox={src.bbox} row />
          <span className="text-small font-medium text-accent-ink">{r.mismatch.seeReceipt}</span>
        </button>
      </>
    );
  }
  if (src.kind === "chat") {
    // the ringed message alone: the messages around it are in the source sheet. With the message before it the
    // "Use ..." buttons fell below the first screen (UI gate 2, B2)
    return <ChatBubble m={ctx.byId.get(src.messageId)} value={value} tz={ctx.tz} time={time} />;
  }
  return <p className="text-small text-ink-secondary">{r.pane.none}</p>;
}
