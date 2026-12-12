"use client";
// The Check screen's three beats (see src/lib/review/beats.ts): the shell they share (step indicator, the beat card,
// the done line, the quiet icon action). Each beat's body lives in its own file: MismatchBeat, NumbersBeat and
// SuspectsBeat. One beat is open at a time; a finished beat folds to one line the user can reopen.
import { Fragment, type ReactNode } from "react";
import { Check, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { CountryCode } from "@/lib/checks/crossChecks";
import type { ReceiptSlot } from "@/lib/case/data";
import type { ReviewField } from "@/lib/review/buildFields";
import type { BeatId } from "@/lib/review/beats";
import type { SourceRef } from "@/components/case/SourcePane";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { MONO, NUM, displayValue } from "./FieldEdit";

const r = t.review;

export type BeatCtx = {
  country: CountryCode;
  tz: string;
  byId: Map<string, ChatMessage>;
  /** the chat's sender the user said is them (or the person they help); "" when they did not say */
  victim: string;
  /** "I'm helping someone": the victim in the chat is "they", not "you" */
  family?: boolean;
  receipts: ReceiptSlot[];
  urls: Map<string, string>;
  /** "See source" for a field */
  see: (ref: SourceRef) => void;
  /** the inline editor's save: null when saved, else the error */
  edit: (f: ReviewField, raw: string) => string | null;
};

/** A field's label in the case's country's terms (Indonesia has no UTR). */
export const labelOf = (f: Pick<ReviewField, "key" | "label">, country: CountryCode) => (country === "id" && f.key === "payment.ref" ? r.refId : f.label);

export const sourceRef = (f: ReviewField, ctx: BeatCtx): SourceRef => ({ id: f.id, label: labelOf(f, ctx.country), source: f.source, value: f.value, display: displayValue(f, ctx.country, ctx.tz) });

/**
 * How a number a user checks is set, never broken inside: an identifier (a UPI ID, an account number) in mono, an
 * amount or a time in Geist with tabular figures (UI gate 2 Type ruling). Below 360 px a long value may wrap rather
 * than push the page sideways. Both overrides carry the important modifier: .mono and .num are outside the cascade
 * layers, so a plain layered utility never wins over them (U4 fix round 1, U5 item 5).
 */
export const valueClass = (key: string, value: string) =>
  cn(
    // the mono face set by the utility, never only by the base-layer .mono, which a row's own font lost to: the UTR
    // and the account read in the sans beside a mono UPI ID (taste-7 ruling 3)
    MONO.has(key) && (value.includes("@") ? "font-mono tabular-nums" : "mono font-mono"),
    NUM.has(key) && "num",
    "whitespace-nowrap max-[359px]:whitespace-normal! max-[359px]:[overflow-wrap:anywhere]!",
  );

/** fmt() for a sentence with parts set apart: each `{name}` becomes the node given for it. */
export function fmtNodes(template: string, vars: Record<string, ReactNode>): ReactNode {
  return template.split(/\{(\w+)\}/).map((part, i) => <Fragment key={i}>{i % 2 ? (vars[part] ?? `{${part}}`) : part}</Fragment>);
}

/** A value inside a sentence that never breaks ("9:41 PM", "₹49,999"). */
export const Nowrap = ({ children }: { children: ReactNode }) => <span className="whitespace-nowrap">{children}</span>;

type ShellState = "open" | "done" | "upcoming";

/**
 * One beat, on the ground between rules (no card): open with its body under "Question n of N" and its heading, or
 * folded to one line (done: a check in ok, its summary and Change; upcoming: the title in ink-2 and Next).
 */
export function BeatShell({
  id,
  n,
  total = 3,
  title,
  aside,
  state,
  summary,
  keepSummary = true,
  onOpen,
  children,
}: {
  id: BeatId;
  n: number;
  /** the number of beats on the page (the "Question n of N" kicker) */
  total?: number;
  title: string;
  aside?: ReactNode;
  state: ShellState;
  summary?: ReactNode;
  /** phones: the summary line stays under a folded beat (else only the title and Change show while another beat is open) */
  keepSummary?: boolean;
  onOpen: () => void;
  /** kept for callers: every open beat now reads the same (the evidence's pen marks carry the alarm) */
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
      className={cn("gh-fill scroll-mt-[calc(var(--case-head)-1px)] border-t border-line", state === "open" ? "pb-10 pt-6 lg:pt-8 lg:first:border-t-0 lg:first:pt-0" : "py-1")}
    >
      {state === "open" ? (
        <div className="mb-6 flex flex-col gap-1">
          <p className="text-small text-ink-2">{fmt(r.beat.counter, { n, total })}</p>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 id={head} className="beat-h min-w-0">
              {title}
            </h2>
            {aside}
          </div>
        </div>
      ) : (
        <div className="flex min-h-12 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3 md:shrink-0">
            {state === "done" ? (
              <CheckCircle size={22} weight="fill" aria-hidden="true" className="shrink-0 text-ok" />
            ) : (
              <span aria-hidden="true" className="w-[22px] shrink-0 text-left tabular-nums text-ink-2">
                {n}
              </span>
            )}
            <h2 id={head} className={cn("min-w-0 text-[19px] leading-[26px]", state === "upcoming" && "text-ink-2")}>
              {title}
            </h2>
          </div>
          {/* desktop: a finished beat is one line, its summary beside the title */}
          {state === "done" && summary && <div className="hidden min-w-0 flex-1 md:block">{summary}</div>}
          {state === "done" && (
            <Button variant="ghost" className="shrink-0" aria-label={fmt(r.beat.changeLabel, { title })} onClick={onOpen}>
              {r.beat.change}
            </Button>
          )}
          {state === "upcoming" && (
            <Button variant="ghost" className="shrink-0" aria-label={fmt(r.beat.nextLabel, { title })} onClick={onOpen}>
              {r.beat.next}
            </Button>
          )}
        </div>
      )}
      {state === "done" && summary && <div className={cn("pb-2 pl-[34px] md:hidden", !keepSummary && "hidden")}>{summary}</div>}
      {state === "open" && children}
    </section>
  );
}

/**
 * Phones: the open beat's primary answer, kept on the screen (U6 item 2: "Yes, these match my receipt" sat far below
 * the first screen). A direct child of the beat's body column, so position: sticky holds it at the bottom of the screen
 * while the beat is in view and it settles in its own place at the end of the beat, where it covers nothing (no page
 * padding needed). Only this one answer, and only an enabled one (a disabled final action stays in the page flow:
 * design direction). From md up the beat shows the answer in its own row instead.
 */
export function StickyAnswer({ children }: { children: ReactNode }) {
  return (
    <div data-beat-primary className="sticky bottom-0 z-10 -mx-5 border-t border-line bg-ground/95 px-5 py-3 backdrop-blur md:hidden">
      {children}
    </div>
  );
}

/** A summary line in one colour: what the user decided. */
/** `plain`: a done beat's summary, beside the beat's own check, takes no second one (UI gate 2, m14). */
export function DoneLine({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-small font-medium text-ink">
      {!plain && <CheckCircle size={20} weight="fill" aria-hidden="true" className="mt-px shrink-0 text-ok" />}
      <span>{children}</span>
    </p>
  );
}

/**
 * A two-way answer as two 48 px toggles (aria-pressed) in one segmented control (Scammer's | Not the scammer's): the
 * chosen side filled with ink and checked.
 */
export function TwoWay<T extends string>({ label, value, options, onChoose }: { label: string; value: T | null; options: [T, string][]; onChoose: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="seg seg-fill w-full shrink-0 md:w-[330px]">
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => onChoose(v)} className="min-w-0 px-3! text-center text-[15px]! leading-5!">
            {on && <Check size={16} weight="bold" aria-hidden="true" />}
            {text}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A one-of-several answer that acts at once ("How much did you send here?": each amount, "Enter the amount", "Not my
 * payment"): the radio rows of every other question, as toggle buttons (aria-pressed) since each answer saves on the
 * spot. `stacked` is kept for callers: the rows are always one flush column.
 */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChoose,
}: {
  label: string;
  value: T | null;
  options: [T, ReactNode][];
  onChoose: (v: T) => void;
  stacked?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="choices w-full">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChoose(v)} className="choice">
          <span className="choice-dot" aria-hidden="true" />
          <span className="min-w-0">{text}</span>
        </button>
      ))}
    </div>
  );
}

/** A quiet action: a brand text action with its icon, a 48 px target, named for screen readers; `text` shows from lg up. */
export function IconAction({ label, onClick, children, text, textClass = "hidden lg:inline" }: { label: string; onClick: () => void; children: ReactNode; text?: string; textClass?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="btn btn-text min-w-12 gap-2"
    >
      {children}
      {text && <span className={textClass}>{text}</span>}
    </button>
  );
}
