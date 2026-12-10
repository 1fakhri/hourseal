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
    MONO.has(key) && (value.includes("@") ? "font-mono tabular-nums" : "mono"),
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
        state === "open" ? (tone === "hero" ? "border-mismatch/35 p-4 md:p-6 dark:border-mismatch/60" : "border-line p-4 md:p-6") : "border-line px-4 py-1.5 md:px-6",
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
            {state === "done" ? <Check size={16} weight="bold" /> : <span className="tabular-nums">{n}</span>}
          </span>
          <h2 id={head} className={cn("min-w-0", state !== "open" && "text-[17px] leading-[26px]", state === "upcoming" && "font-medium text-ink-secondary")}>
            {title}
          </h2>
          {state === "open" && aside}
        </div>
        {/* desktop: a finished beat is one line, its summary beside the title */}
        {state === "done" && summary && <div className="hidden min-w-0 flex-1 md:block">{summary}</div>}
        {state === "done" && (
          <Button variant="ghost" className="-mr-2 shrink-0 px-3" aria-label={fmt(r.beat.changeLabel, { title })} onClick={onOpen}>
            {r.beat.change}
          </Button>
        )}
        {state === "upcoming" && (
          <Button variant="ghost" className="-mr-2 shrink-0 px-3 text-ink-secondary" aria-label={fmt(r.beat.nextLabel, { title })} onClick={onOpen}>
            {r.beat.next}
          </Button>
        )}
      </div>
      {state === "done" && summary && <div className={cn("mt-1 pb-1 sm:pl-11 md:hidden", !keepSummary && "hidden")}>{summary}</div>}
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
    <div data-beat-primary className="sticky bottom-0 z-10 -mx-4 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
      {children}
    </div>
  );
}

/** A summary line in one colour: what the user decided. */
/** `plain`: a done beat's summary, beside the beat's own check, takes no second one (UI gate 2, m14). */
export function DoneLine({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-small font-medium text-ok">
      {!plain && <CheckCircle size={20} aria-hidden="true" className="mt-px shrink-0" />}
      <span>{children}</span>
    </p>
  );
}

/**
 * A two-way answer as two 48 px toggles (aria-pressed), styled as the suspects' Scammer's | Not the scammer's: the
 * selected side is the accent wash with an accent-ink ring.
 */
export function TwoWay<T extends string>({ label, value, options, onChoose }: { label: string; value: T | null; options: [T, string][]; onChoose: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex w-full shrink-0 gap-1 rounded-control border border-line bg-subtle p-1 md:w-[310px]">
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChoose(v)}
            className={cn(
              // a label longer than its half wraps inside its own button, never past its edge (U6 item 4)
              "inline-flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-center text-small leading-5 font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
              on ? "bg-accent-wash text-ink shadow-[inset_0_0_0_2px_var(--accent-ink)]" : "text-ink-secondary hover:bg-surface hover:text-ink",
            )}
          >
            {on && <Check size={16} weight="bold" aria-hidden="true" />}
            {text}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A one-of-several answer as 48 px toggles (aria-pressed): two to a row on phones, in one row from md up when they fit.
 * Used for "How much did you send here?" (each amount, "Enter the amount", "Not my payment"). Each option is its own
 * bordered surface with a gap between them, so they read as separate buttons (U6 item 7: on one grey track they read
 * as one block); the selected one is the accent wash with an accent-ink ring and a check.
 */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChoose,
  stacked = false,
}: {
  label: string;
  value: T | null;
  options: [T, ReactNode][];
  onChoose: (v: T) => void;
  /** one choice per row, full width, its words left-aligned (choices that carry a line of their own, U4 item 6) */
  stacked?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("w-full gap-2", stacked ? "flex flex-col" : "grid grid-cols-2 md:flex md:flex-wrap")}
    >
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChoose(v)}
            className={cn(
              // each choice as wide as its words (never painted over the next one in a narrow column): they wrap instead
              "inline-flex min-h-12 min-w-0 items-center gap-2 rounded-control border px-3 text-small font-medium transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98]",
              stacked ? "w-full justify-start py-2.5 text-left" : "justify-center text-center md:min-w-fit md:flex-auto md:whitespace-nowrap",
              on
                ? "border-accent-ink bg-accent-wash text-ink shadow-[inset_0_0_0_1px_var(--accent-ink)]"
                : "border-line-strong bg-surface text-ink hover:bg-subtle",
            )}
          >
            {/* a radio-like mark on every option: empty until chosen, then a check (the selected state is never colour alone) */}
            <span
              aria-hidden="true"
              className={cn("grid size-5 shrink-0 place-items-center rounded-full border-2", on ? "border-accent-ink bg-accent-ink text-surface" : "border-line-strong bg-surface")}
            >
              {on && <Check size={12} weight="bold" />}
            </span>
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** A quiet action as an icon: a 48 px target, named for screen readers and shown as a tooltip. `text` shows from lg up. */
export function IconAction({ label, onClick, children, text, textClass = "hidden lg:inline" }: { label: string; onClick: () => void; children: ReactNode; text?: string; textClass?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control px-3 text-[17px] font-medium text-ink transition-colors duration-150 hover:bg-subtle active:scale-[0.98]"
    >
      {children}
      {text && <span className={textClass}>{text}</span>}
    </button>
  );
}
