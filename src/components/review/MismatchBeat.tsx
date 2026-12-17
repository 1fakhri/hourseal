"use client";
// Check, page 1, "One thing doesn't match" (build/mockups-v3 check-mismatch.html): the difference as the page's H1, the
// receipt and the chat side by side with each value ringed by the red pen and the pen's line between them, the pen's
// note, then the question as radio rows. Continue is the action bar's primary. A value the user types ("Neither") is
// theirs: it settles the mismatch and is never called the receipt's. Several differences are asked one after another.
import { useId, useRef, useState, type ReactNode } from "react";
import { fmt, t } from "@/i18n";
import { formatMoney, formatMoneyPrinted } from "@/lib/checks/crossChecks";
import { formatClock, formatDay, formatDayTime } from "@/lib/case/format";
import type { ChatMessage } from "@/lib/chat/parse";
import type { ReceiptSlot } from "@/lib/case/data";
import { LOOKALIKE_REASON, type ReviewSource } from "@/lib/review/buildFields";
import { choiceWording, type ChoiceWording, type MismatchItem, type Use } from "@/lib/review/beats";
import { Button, ButtonHint } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { cn } from "@/ui/cn";
import { Bubble, ChatColumn } from "@/components/artefacts/ChatColumn";
import { PenConnector, PenRing } from "@/components/artefacts/PenRing";
import { ReceiptSlip, type ReceiptRow } from "@/components/artefacts/ReceiptSlip";
import { fmtNodes } from "@/ui/fmtNodes";
import { Nowrap, labelOf, type BeatCtx } from "./Beats";
import { MONO, showValue } from "./FieldEdit";
import { RingedText } from "./Sources";
import { findIn } from "@/components/case/SourcePane";

const r = t.review;

/** The pen's marks: the receipt's ring, the chat bubble and the chat's ring (PenConnector finds them by these). */
export const RING_A = "rA";
export const RING_B = "rB";
export const BUBBLE_B = "rB-b";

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

/** Where the page's primary goes: the action bar (ReviewScreen), or in place (the component tests). `back`: the bar's
 *  Back for this question when it is not the page's own (the difference before this one, V3 final fix M1). */
export type BarSlot = (primary: ReactNode, back?: () => void) => ReactNode;
const inPlace: BarSlot = (primary) => primary;

export function MismatchBody({
  items,
  ctx,
  onChoose,
  onType,
  onDone,
  bar = inPlace,
  draw = false,
}: {
  items: MismatchItem[];
  ctx: BeatCtx;
  /** the answer for one difference (an answered one is answered again: the screen clears the old answer first) */
  onChoose: (m: MismatchItem, use: Use) => void;
  /** "Neither": the typed value (null when saved, else the error) */
  onType: (m: MismatchItem, raw: string) => string | null;
  /** every difference answered: the next page */
  onDone?: () => void;
  bar?: BarSlot;
  /** the pen draws itself once (the first time the page shows) */
  draw?: boolean;
}) {
  // the first difference still open, else (Back from the next page) the first one, its answer kept
  const [i, setI] = useState(() => Math.max(0, items.findIndex((m) => !m.chosen)));
  const at = Math.min(i, items.length - 1);
  const m = items[at];
  if (!m) return null;
  const many = items.length > 1;
  const advance = () => {
    if (at < items.length - 1) setI(at + 1);
    else onDone?.();
  };
  // Back from the second difference on is the difference before it, never the page before this one
  const here: BarSlot = at > 0 ? (primary) => bar(primary, () => setI(at - 1)) : bar;
  return (
    <Question
      key={m.key}
      m={m}
      ctx={ctx}
      counter={many ? fmt(r.mismatch.counter, { i: at + 1, n: items.length }) : undefined}
      title={many ? fmt(r.mismatch.titleMany, { n: items.length }) : r.mismatch.title}
      onChoose={onChoose}
      onType={onType}
      onAnswered={advance}
      bar={here}
      draw={draw && at === 0}
    />
  );
}

/**
 * One difference: the label and the sentence (the page's H1), the evidence pair, the pen's note, then the question as
 * radio rows ("₹49,999 as on the receipt"). The action bar's Continue waits for an answer.
 */
function Question({
  m,
  ctx,
  counter,
  title,
  onChoose,
  onType,
  onAnswered,
  bar,
  draw,
}: {
  m: MismatchItem;
  ctx: BeatCtx;
  counter?: string;
  title: string;
  onChoose: (m: MismatchItem, use: Use) => void;
  onType: (m: MismatchItem, raw: string) => string | null;
  onAnswered: () => void;
  bar: BarSlot;
  draw: boolean;
}) {
  const uid = useId();
  const formId = `${uid}-form`;
  const waitId = `${uid}-wait`;
  // Back from the next page: the answer given stays chosen
  const [pick, setPick] = useState<Use | "neither" | null>(m.chosen);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const parts = (use: Use) => ({ value: show(m, m[use].value, ctx), from: m.typed === use ? r.mismatch.as.typed : r.mismatch.as[use] });
  /** the radio's name reads as the sentence ("₹49,999, as on the receipt"); the row shows the two parts apart */
  const nameOf = (use: Use) => fmt(r.mismatch.answerName, parts(use));
  const answer = (use: Use) => {
    const { value, from } = parts(use);
    return (
      <span className="min-w-0" aria-hidden="true">
        <span className={cn("c-main", MONO.has(m.field.key) ? "mono" : "num")}>{value}</span> <span className="c-sub">{from}</span>
      </span>
    );
  };
  const submit = () => {
    if (pick === "receipt" || pick === "chat") {
      // the same answer again (Back, then Continue): nothing to save
      if (pick !== m.chosen) onChoose(m, pick);
      return onAnswered();
    }
    if (pick !== "neither") return;
    const err = onType(m, draft);
    setError(err);
    if (err) return input.current?.focus();
    onAnswered();
  };
  const note = penNote(m, ctx);
  const slot = m.receipt.source.kind === "receipt" ? ctx.receipts.find((s) => s.fileId === (m.receipt.source as { fileId: string }).fileId) : undefined;
  const typedReceipt = m.typed === "receipt";
  const ringA = !typedReceipt && !!m.receipt.value.trim();
  const chat = chatSide(m, ctx, draw);
  const seeSrc = m.receipt.source;
  const canSee = seeSrc.kind === "receipt" && !!ctx.urls.get(seeSrc.fileId) && !!slot;
  const see = () => ctx.see({ id: m.field.id, label: labelOf(m.field, ctx.country), source: seeSrc, value: m.receipt.value, display: show(m, m.receipt.value, ctx) });
  const doubt = !typedReceipt && m.kind === "amount" && [m.field.reason, ...(m.field.notes ?? [])].includes(LOOKALIKE_REASON);

  return (
    <form
      id={formId}
      data-mismatch={m.kind}
      className="check-q"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      <p className="label q-label">{counter ? `${title}. ${counter}` : title}</p>
      <h1 className="app-h1 long">
        {fmtNodes(mismatchSentence(m, ctx), {
          receipt: <Nowrap>{show(m, m.receipt.value, ctx)}</Nowrap>,
          chat: <Nowrap>{show(m, m.chat.value, ctx)}</Nowrap>,
        })}
      </h1>
      {/* the sentence above says it: the lead is for screen readers only */}
      <p className="sr-only">{m.typed ? r.mismatch.leadTyped : r.mismatch.lead}</p>

      <div className={cn("pair", draw && "draw")} data-pair="">
        <div data-side="receipt">
          <p className="pair-cap">{typedReceipt ? r.mismatch.typedSide : r.pair.receipt}</p>
          {typedReceipt ? <TypedCard m={m} ctx={ctx} /> : <ReceiptPart m={m} ctx={ctx} slot={slot} ring={ringA} draw={draw} />}
        </div>
        <div data-side="chat">
          <p className="pair-cap">{r.pair.chat}</p>
          {m.typed === "chat" ? <TypedCard m={m} ctx={ctx} use="chat" /> : chat.node}
        </div>
        {ringA && chat.ringed && <PenConnector a={RING_A} b={BUBBLE_B} c={RING_B} draw={draw} />}
        {note && ringA && chat.ringed && (
          <p className="pen-note pair-note" aria-hidden="true">
            {note}
          </p>
        )}
      </div>
      {doubt && <p className="small mt-2">{r.mismatch.hardToRead}</p>}

      <fieldset className="q-block">
        <legend>
          <h2 className="app-h2">{r.mismatch.question[m.kind]}</h2>
        </legend>
        {/* the pen's note in words for a screen reader (the drawn one is decorative) */}
        {note && <p className="sr-only">{note}</p>}
        <div className="choice-set">
          {(["receipt", "chat"] as const).map((use) => (
            <label key={use} className="choice">
              <input type="radio" name={`${uid}-use`} value={use} aria-label={nameOf(use)} checked={pick === use} onChange={() => setPick(use)} />
              <span className="rd" aria-hidden="true" />
              {answer(use)}
            </label>
          ))}
          <label className="choice">
            <input
              type="radio"
              name={`${uid}-use`}
              value="neither"
              checked={pick === "neither"}
              onChange={() => {
                setPick("neither");
                setError(null);
                // start from the receipt's value, ready to correct
                if (!draft) setDraft(show(m, m.receipt.value, ctx));
                requestAnimationFrame(() => input.current?.select());
              }}
            />
            <span className="rd" aria-hidden="true" />
            <span className="min-w-0">
              <span className="c-main">{r.mismatch.neitherMain}</span> <span className="c-sub">{r.mismatch.neitherSub[m.kind]}</span>
            </span>
          </label>
        </div>
      </fieldset>

      {pick === "neither" && (
        <div className="mt-4 flex max-w-[400px] flex-col gap-1.5">
          <label htmlFor={`${uid}-typed`} className="font-medium text-ink">
            {r.mismatch.typeLabel[m.kind]}
          </label>
          <p id={`${uid}-help`} className="text-sm text-ink-2">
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
            className={cn("input", MONO.has(m.field.key) ? "mono" : "num")}
          />
          {error && (
            <p id={`${uid}-err`} role="alert" className="flex items-center gap-2 text-sm font-medium text-pen">
              <Icon name="alert" className="shrink-0" />
              {error}
            </p>
          )}
          <Button
            variant="text"
            className="self-start"
            onClick={(ev) => {
              // the button goes with the field: focus returns to the Neither answer, not to the page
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

      <p className="small q-why">
        {m.kind === "time" ? r.mismatch.timeHint : r.mismatch.why}
        {canSee && (
          <>
            {" "}
            <button type="button" onClick={see} className="inline-link">
              {r.mismatch.seeReceipt}
            </button>
          </>
        )}
      </p>
      {/* a waiting primary says what it waits for */}
      {!pick && <ButtonHint id={waitId}>{r.mismatch.chooseOne}</ButtonHint>}

      {bar(
        <Button type="submit" form={formId} disabled={!pick} aria-describedby={pick ? undefined : waitId}>
          {r.mismatch.continue}
        </Button>,
      )}
    </form>
  );
}

/** "One rupee apart.": the pen's note for two amounts (the gap only: the heading below asks the question); none for a time or a reference. */
function penNote(m: MismatchItem, ctx: BeatCtx): string | null {
  if (m.kind !== "amount" || m.typed) return null;
  const a = Number(m.receipt.value);
  const b = Number(m.chat.value);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
  const diff = Math.round(Math.abs(a - b) * 100) / 100;
  if (diff === 1) return r.mismatch.penNoteOne[ctx.country];
  return fmt(r.mismatch.penNote, { diff: formatMoney(String(diff), ctx.country) });
}

/** A value the user typed in place of a side's: said in words, never drawn as the receipt or the chat. */
function TypedCard({ m, ctx, use = "receipt" }: { m: MismatchItem; ctx: BeatCtx; use?: Use }) {
  return (
    <div className="typed-card">
      <p className={cn("typed-value", MONO.has(m.field.key) ? "mono" : "num")}>{show(m, m[use].value, ctx)}</p>
      <p className="small">{r.mismatch.typedNote}</p>
    </div>
  );
}

/** The slip's time: the day and the clock each kept whole, the line free to break between them (the label beside it
 *  never wraps, so a long day like "Wed 16 Dec," moves the clock to a second line instead of overflowing the slip). */
function SlipTime({ text }: { text: string }) {
  const at = text.lastIndexOf(", ");
  if (at < 0) return <span className="num">{text}</span>;
  return (
    <>
      <span className="num">{text.slice(0, at + 1)}</span> <span className="num">{text.slice(at + 2)}</span>
    </>
  );
}

/** A receipt time as the slip shows it ("20 Nov 2026, 9:41 PM"), or the words as read. */
const slipTime = (v: string, tz: string) => (/^\d{4}-\d{2}-\d{2}T/.test(v) ? formatDayTime(v, tz) : v);

/**
 * The receipt side: the slip rebuilt from what was read from the user's own receipt (the screenshot itself opens with
 * "See the whole receipt"), the value that differs ringed. From 721 px the From and Bank rows are hidden (check.css):
 * the pair stays short enough for the question to show without scrolling.
 */
function ReceiptPart({ m, ctx, slot, ring, draw }: { m: MismatchItem; ctx: BeatCtx; slot: ReceiptSlot | undefined; ring: boolean; draw: boolean }) {
  const f = slot?.fields;
  const value = show(m, m.receipt.value, ctx);
  const ringed = (node: ReactNode) =>
    ring ? (
      <PenRing id={RING_A} draw={draw}>
        {node}
      </PenRing>
    ) : (
      node
    );
  // the slip prints the amount as the receipt does ("₹49,999.00", the decimals as read), not as HourSeal writes it
  const read = f?.amount?.value;
  const printed = (v: string) => formatMoneyPrinted(v, ctx.country);
  const receiptAmount = read && Number(read) === Number(m.receipt.value) ? printed(read) : printed(m.receipt.value);
  const amount = m.kind === "amount" ? (m.receipt.value ? ringed(receiptAmount) : undefined) : read ? printed(read) : undefined;
  const payer = f?.payerName?.value || f?.payer?.value;
  const bank = [f?.payerBank?.value, f?.payerAccount?.value && `a/c ${f.payerAccount.value}`].filter(Boolean).join(" ");
  const time = f?.time?.value;
  const ref = f?.ref?.value;
  const rows: ReceiptRow[] = [];
  if (payer) rows.push({ label: r.mismatch.rows.from, value: payer, className: "r-from" });
  if (bank) rows.push({ label: r.mismatch.rows.bank, value: bank, className: "r-bank" });
  if (m.kind === "ref") rows.push({ label: ctx.country === "in" ? r.mismatch.rows.utr : r.mismatch.rows.ref, value: ringed(<span className="num">{value}</span>) });
  else if (ref) rows.push({ label: ctx.country === "in" ? r.mismatch.rows.utr : r.mismatch.rows.ref, value: <span className="num">{ref}</span> });
  // the ringed row always shows (r-date hides only a time that is not the question)
  if (m.kind === "time") rows.push({ label: r.mismatch.rows.time, value: ringed(<span className="num">{value}</span>) });
  else if (time) rows.push({ label: r.mismatch.rows.time, value: <SlipTime text={slipTime(time, ctx.tz)} />, className: "r-date" });
  const payee = f?.payee?.value || f?.account?.value;
  return (
    <ReceiptSlip
      aria-label={r.mismatch.receiptLabel}
      role="group"
      amount={amount}
      paidTo={f?.payeeName?.value ? fmt(r.mismatch.paidTo, { name: f.payeeName.value }) : undefined}
      upi={payee}
      rows={rows}
    />
  );
}

/** The chat side: the one message the value came from, the value ringed in it (its clock, for a time). */
function chatSide(m: MismatchItem, ctx: BeatCtx, draw: boolean): { node: ReactNode; ringed: boolean } {
  const src: ReviewSource = m.chat.source;
  if (src.kind !== "chat") return { node: <p className="small">{r.pane.none}</p>, ringed: false };
  const msg = ctx.byId.get(src.messageId);
  if (!msg) return { node: <p className="small">{r.pane.none}</p>, ringed: false };
  const mine = !!ctx.victim && msg.sender === ctx.victim;
  // the message before it names the chat's other side for the column head: a message with words, never "<Media omitted>"
  let before: ChatMessage | undefined;
  for (const x of ctx.byId.values()) {
    if (x === msg) break;
    if (!x.system && !/^<[^>]*omitted>$/i.test(x.text.trim())) before = x;
  }
  const head = mine ? (before && before.sender !== ctx.victim ? before.sender : otherSender(ctx)) : msg.sender;
  const clock = formatClock(msg.at, ctx.tz);
  const time = m.kind === "time";
  const value = m.chat.value;
  // the ring needs the value in the words: a time rings the clock; a value the text does not show is not ringed
  const ringed = time || !!findIn(msg.text, value);
  return {
    ringed,
    node: (
      <ChatColumn name={head ?? r.mismatch.chatSide} note={r.mismatch.chatNote} role="group" aria-label={r.mismatch.chatLabel}>
        <Bubble
          id={BUBBLE_B}
          dir={mine ? "out" : "in"}
          time={
            time ? (
              <mark className="pen-mark">
                <PenRing id={RING_B} draw={draw}>
                  {clock}
                </PenRing>
              </mark>
            ) : (
              clock
            )
          }
        >
          {time ? msg.text : <RingedText text={msg.text} value={value} id={RING_B} draw={draw} />}
        </Bubble>
      </ChatColumn>
    ),
  };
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

/** The chat's other side (the title of the column) when the ringed message is the user's own. */
function otherSender(ctx: BeatCtx): string | undefined {
  for (const x of ctx.byId.values()) if (!x.system && x.sender !== ctx.victim) return x.sender;
  return undefined;
}
