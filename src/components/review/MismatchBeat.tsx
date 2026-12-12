"use client";
// Beat 1, "One thing doesn't match": each payment number the receipt and the chat disagree on, both sides side by
// side (the receipt slip and the chat column, the value ringed by the red pen in each), and the question as radio
// sentences. A value the user types ("Neither") is theirs: it settles the mismatch and is never called the receipt's.
import { useId, useRef, useState } from "react";
import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatClock, formatDay, formatDayTime } from "@/lib/case/format";
import type { ChatMessage } from "@/lib/chat/parse";
import { LOOKALIKE_REASON, type ReviewSource } from "@/lib/review/buildFields";
import { choiceWording, type ChoiceWording, type MismatchItem, type Use } from "@/lib/review/beats";
import { Button, ButtonHint } from "@/ui/Button";
import { Choice, ChoiceGroup } from "@/ui/Choice";
import { cn } from "@/ui/cn";
import { Bubble, ChatColumn } from "@/components/artefacts/ChatColumn";
import { PenRing } from "@/components/artefacts/PenMark";
import { DoneLine, Nowrap, fmtNodes, labelOf, type BeatCtx } from "./Beats";
import { MONO, showValue } from "./FieldEdit";
import { ReceiptShot } from "./ReceiptShot";
import { RingedText } from "./Sources";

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
  /** "Neither": the typed value (null when saved, else the error) */
  onType: (m: MismatchItem, raw: string) => string | null;
}) {
  const resolved = items.filter((m) => m.chosen);
  const current = items.find((m) => !m.chosen);
  const many = items.length > 1;
  return (
    <div className="flex flex-col gap-6">
      {resolved.length > 0 && (
        <ul className="flex flex-col border-b border-line">
          {resolved.map((m) => (
            <li key={m.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line py-1">
              <DoneLine>
                <Resolved m={m} ctx={ctx} />
              </DoneLine>
              <Button variant="ghost" className="shrink-0" aria-label={fmt(r.mismatch.changeLabel, { what: r.mismatch.what[m.kind] })} onClick={() => onClear(m)}>
                {r.mismatch.change}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {current && (
        <Question
          key={current.key}
          m={current}
          ctx={ctx}
          counter={many ? fmt(r.mismatch.counter, { i: items.indexOf(current) + 1, n: items.length }) : undefined}
          onChoose={onChoose}
          onType={onType}
        />
      )}
    </div>
  );
}

/**
 * One difference (handoff "Check"): the sentence, the evidence pair (the receipt slip and the chat column, each value
 * ringed by the red pen), then the question as three radio sentences and a Continue that waits for an answer.
 */
function Question({
  m,
  ctx,
  counter,
  onChoose,
  onType,
}: {
  m: MismatchItem;
  ctx: BeatCtx;
  counter?: string;
  onChoose: (m: MismatchItem, use: Use) => void;
  onType: (m: MismatchItem, raw: string) => string | null;
}) {
  const uid = useId();
  const [pick, setPick] = useState<Use | "neither" | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const choice = (use: Use) => {
    const value = show(m, m[use].value, ctx);
    const tpl = m.typed === use ? r.mismatch.choiceTyped : use === "receipt" ? r.mismatch.choiceReceipt : r.mismatch.choiceChat;
    // inside a sentence an identifier stays in the sentence's face (taste-4 ruling 1): never mono here
    return fmtNodes(tpl, { value: <span className="n">{value}</span> });
  };
  const submit = () => {
    if (pick === "receipt" || pick === "chat") return onChoose(m, pick);
    if (pick !== "neither") return;
    const err = onType(m, draft);
    setError(err);
    if (err) input.current?.focus();
  };
  return (
    <form
      data-mismatch={m.kind}
      className="gh-fill flex flex-col gap-6 lg:gap-5"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-col gap-1">
        {counter && <p className="text-small text-ink-2">{counter}</p>}
        <p className="text-[18px] font-medium leading-7 text-ink lg:text-[19px]">
          {fmtNodes(mismatchSentence(m, ctx), {
            receipt: <Nowrap>{show(m, m.receipt.value, ctx)}</Nowrap>,
            chat: <Nowrap>{show(m, m.chat.value, ctx)}</Nowrap>,
          })}
        </p>
        {/* the sentence above says it: the lead is for screen readers only (B2; from md too since the R3 review, I2) */}
        <p className="sr-only">{m.typed ? r.mismatch.leadTyped : r.mismatch.lead}</p>
        {m.kind === "time" && <p className="text-small text-ink-2">{r.mismatch.timeHint}</p>}
      </div>

      <div className="ev">
        {side(m, "receipt", ctx)}
        {side(m, "chat", ctx)}
      </div>

      <ChoiceGroup legend={r.mismatch.question[m.kind]} legendAs="h3" className="ev-q">
        {(["receipt", "chat"] as const).map((use) => (
          <Choice key={use} name={`${uid}-use`} value={use} checked={pick === use} onChange={() => setPick(use)}>
            {choice(use)}
          </Choice>
        ))}
        <Choice
          name={`${uid}-use`}
          value="neither"
          checked={pick === "neither"}
          onChange={() => {
            setPick("neither");
            setError(null);
            // as before the restyle: start from the receipt's value, ready to correct
            if (!draft) setDraft(show(m, m.receipt.value, ctx));
            requestAnimationFrame(() => input.current?.select());
          }}
        >
          {r.mismatch.neither[m.kind]}
        </Choice>
      </ChoiceGroup>

      {pick === "neither" && (
        <div className="flex max-w-[400px] flex-col gap-1.5">
          <label htmlFor={`${uid}-typed`} className="font-medium text-ink">
            {r.mismatch.typeLabel[m.kind]}
          </label>
          <p id={`${uid}-help`} className="text-small text-ink-2">
            {typeHelp(m.field.key, ctx.country)}
          </p>
          <input
            id={`${uid}-typed`}
            ref={input}
            value={draft}
            inputMode={m.kind === "amount" ? "decimal" : undefined}
            onChange={(ev) => setDraft(ev.target.value)}
            aria-describedby={error ? `${uid}-help ${uid}-err` : `${uid}-help`}
            aria-invalid={error ? true : undefined}
            className={cn("input", MONO.has(m.field.key) ? "id" : "tabular-nums")}
          />
          {error && (
            <p id={`${uid}-err`} role="alert" className="flex items-center gap-2 text-small font-medium text-red">
              <WarningOctagon size={20} aria-hidden="true" className="shrink-0" />
              {error}
            </p>
          )}
          <Button
            variant="ghost"
            className="self-start"
            onClick={(ev) => {
              // the button goes with the field: focus returns to the Neither answer, not to the page (R3 review, M10)
              const form = ev.currentTarget.form;
              setPick(null);
              setDraft("");
              setError(null);
              requestAnimationFrame(() => form?.querySelector<HTMLInputElement>('input[type="radio"][value="neither"]')?.focus());
            }}
          >
            {r.cancel}
          </Button>
        </div>
      )}

      <div className="flex flex-col items-stretch gap-1 lg:items-start">
        {/* a waiting primary says what it waits for (taste-6 ruling 7) */}
        <Button type="submit" disabled={!pick} aria-describedby={pick ? undefined : `${uid}-wait`} className="w-full lg:w-auto">
          {r.mismatch.continue}
        </Button>
        {!pick && <ButtonHint id={`${uid}-wait`}>{r.mismatch.chooseOne}</ButtonHint>}
      </div>
    </form>
  );
}

/** One side of the evidence pair: what the receipt or the chat shows, the value ringed; a typed side says so in words. */
function side(m: MismatchItem, use: Use, ctx: BeatCtx) {
  const receipt = use === "receipt";
  const typed = m.typed === use;
  const value = show(m, m[use].value, ctx);
  const doubt = receipt && !typed && m.kind === "amount" && [m.field.reason, ...(m.field.notes ?? [])].includes(LOOKALIKE_REASON);
  const src = m[use].source;
  const see = () => ctx.see({ id: m.field.id, label: labelOf(m.field, ctx.country), source: src, value: m[use].value, display: value });
  // on a phone "See the whole receipt" sits at the caption's right, so the whole ringed row and the first answer both
  // fit the first screen (taste-7 ruling 7); from 760 it is under the screenshot
  const seeSm = !typed && src.kind === "receipt" && !!ctx.urls.get(src.fileId) && ctx.receipts.some((x) => x.fileId === src.fileId);
  return (
    <figure data-side={use}>
      <figcaption className={cn(seeSm && "ev-cap")}>
        <span>{typed ? r.mismatch.typedSide : receipt ? r.mismatch.receiptSide : r.mismatch.chatSide}</span>
        {seeSm && (
          <button type="button" onClick={see} className="btn btn-text ev-see-sm text-small">
            {r.mismatch.seeReceipt}
          </button>
        )}
      </figcaption>
      {typed ? (
        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <p className={cn("text-[22px] font-semibold leading-7 text-ink", MONO.has(m.field.key) ? "id" : "num")}>{value}</p>
          <p className="text-small text-ink-2">{r.mismatch.typedNote}</p>
        </div>
      ) : (
        <SourceVisual src={src} value={m[use].value} ctx={ctx} time={m.kind === "time"} onSee={see} />
      )}
      {doubt && <p className="mt-2 text-small text-ink-2">{r.mismatch.hardToRead}</p>}
    </figure>
  );
}

/** The line under the typed answer's label: the case's country's example for an amount. */
function typeHelp(key: string, country: BeatCtx["country"]): string {
  if (key === "payment.time") return r.help.time;
  if (key === "payment.amount") return r.help.amount[country];
  return r.help.text;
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

/**
 * Where a side's value came from. The receipt: the user's own screenshot on the slip, the value ringed; from 760 the
 * whole receipt (a tall phone screenshot: a window round the value), under it the value's row only, zoomed to read, and
 * the row opens the whole receipt in the source sheet (UI gate 2, M4). The chat: one chat column, the message before
 * for context from 760, the value ringed in its message (or its time, for a time).
 */
function SourceVisual({ src, value, ctx, time, onSee }: { src: ReviewSource; value: string; ctx: BeatCtx; time: boolean; onSee: () => void }) {
  if (src.kind === "receipt") {
    const slot = ctx.receipts.find((s) => s.fileId === src.fileId);
    const url = ctx.urls.get(src.fileId);
    return (
      <div className="ev-src">
        {/* .ev-lg / .ev-sm switch at 760 (component classes: no display utility on the same element, it would win).
            From 760 the screenshot is scaled from the ringed row (about 15 px text) and windowed to the chat's height. */}
        <div className="ev-lg">
          <ReceiptShot slot={slot} url={url} bbox={src.bbox} mode="focus" />
          {slot && url && (
            <button type="button" onClick={onSee} className="btn btn-text self-start text-small">
              {r.mismatch.seeReceipt}
            </button>
          )}
        </div>
        {/* (its "See the whole receipt" is in the caption above, on the right) */}
        <div className="ev-sm">
          <ReceiptShot slot={slot} url={url} bbox={src.bbox} mode="line" />
        </div>
      </div>
    );
  }
  if (src.kind === "chat") {
    const msg = ctx.byId.get(src.messageId);
    if (!msg) return <p className="text-small text-ink-2">{r.pane.none}</p>;
    const mine = !!ctx.victim && msg.sender === ctx.victim;
    // the message before it in the chat, for context (from 760): a message with words, never a "<Media omitted>" line
    let before: ChatMessage | undefined;
    for (const x of ctx.byId.values()) {
      if (x === msg) break;
      if (!x.system && !/^<[^>]*omitted>$/i.test(x.text.trim())) before = x;
    }
    const head = mine ? (before && before.sender !== ctx.victim ? before.sender : otherSender(ctx)) : msg.sender;
    const clock = formatClock(msg.at, ctx.tz);
    return (
      <ChatColumn name={head ?? r.mismatch.chatSide} note={r.mismatch.chatNote}>
        {before && (
          <div className="ev-before">
            <Bubble dir={ctx.victim && before.sender === ctx.victim ? "out" : "in"} time={formatClock(before.at, ctx.tz)} className="bub-pre">
              {before.text}
            </Bubble>
          </div>
        )}
        <Bubble
          dir={mine ? "out" : "in"}
          className="bub-pre"
          time={
            time ? (
              <mark className="pen-mark">
                <PenRing seed={1.3} padX={4} margin={0} delay={0.9}>
                  {clock}
                </PenRing>
              </mark>
            ) : (
              clock
            )
          }
        >
          {time ? msg.text : <RingedText text={msg.text} value={value} />}
        </Bubble>
      </ChatColumn>
    );
  }
  return <p className="text-small text-ink-2">{r.pane.none}</p>;
}

/** The chat's other side (the title of the column) when the ringed message is the user's own. */
function otherSender(ctx: BeatCtx): string | undefined {
  for (const x of ctx.byId.values()) if (!x.system && x.sender !== ctx.victim) return x.sender;
  return undefined;
}
