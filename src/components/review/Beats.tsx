"use client";
// What the Check pages share (see src/lib/review/beats.ts): the context each page reads, how a value is set, and the two
// answer controls (a pair of compact choices, a column of choice rows). Each page lives in its own file: MismatchBeat,
// NumbersBeat and SuspectsBeat; ReviewScreen shows one of them at a time (?q=) with the action bar under it.
import { Fragment, type ReactNode } from "react";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { ChatMessage } from "@/lib/chat/parse";
import type { CountryCode } from "@/lib/checks/crossChecks";
import type { ReceiptSlot } from "@/lib/case/data";
import type { ReviewField } from "@/lib/review/buildFields";
import type { SourceRef } from "@/components/case/SourcePane";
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
  /** each file's name by its id ("in-receipt.png"), for "Where these came from" */
  names?: Map<string, string>;
  /** "See source" for a field */
  see: (ref: SourceRef) => void;
  /** the inline editor's save: null when saved, else the error */
  edit: (f: ReviewField, raw: string) => string | null;
};

/** A field's label in the case's country's terms (Indonesia has no UTR). */
export const labelOf = (f: Pick<ReviewField, "key" | "label">, country: CountryCode) => (country === "id" && f.key === "payment.ref" ? r.refId : f.label);

export const sourceRef = (f: ReviewField, ctx: BeatCtx): SourceRef => ({ id: f.id, label: labelOf(f, ctx.country), source: f.source, value: f.value, display: displayValue(f, ctx.country, ctx.tz) });

/**
 * How a number a user checks is set, never broken inside: an identifier (a UPI ID, an account number) in mono, an amount
 * or a time in the sans. Below 360 px a long value may wrap rather than push the page sideways. Both overrides carry the
 * important modifier: .mono and .num are outside the cascade layers, so a plain layered utility never wins over them.
 */
export const valueClass = (key: string) =>
  cn(MONO.has(key) && "mono", NUM.has(key) && "num", "whitespace-nowrap max-[359px]:whitespace-normal! max-[359px]:[overflow-wrap:anywhere]!");

/** fmt() for a sentence with parts set apart: each `{name}` becomes the node given for it. */
export function fmtNodes(template: string, vars: Record<string, ReactNode>): ReactNode {
  return template.split(/\{(\w+)\}/).map((part, i) => <Fragment key={i}>{i % 2 ? (vars[part] ?? `{${part}}`) : part}</Fragment>);
}

/** A value inside a sentence that never breaks ("9:41 PM", "₹49,999"). */
export const Nowrap = ({ children }: { children: ReactNode }) => <span className="whitespace-nowrap">{children}</span>;

/**
 * A two-way answer that acts at once (Scammer's | Not the scammer's; Yes, it's mine | Not my payment): two compact
 * choices (check-who.html `.who-ch`), toggle buttons (aria-pressed), nothing pressed until the user taps one. Each part
 * names what it answers for (`named`: ", rbi.safecustody@oksbi") so voice control can tell the rows apart.
 */
export function TwoWay<T extends string>({
  label,
  value,
  options,
  onChoose,
  named,
  describedBy,
}: {
  label: string;
  value: T | null;
  options: [T, string][];
  onChoose: (v: T) => void;
  named?: string;
  describedBy?: string;
}) {
  return (
    <div role="group" aria-label={label} aria-describedby={describedBy} className="who-ch">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          // the name says which detail it answers for ("Scammer's, rbi.safecustody@oksbi"); a hidden span would read
          // with a space before its comma
          aria-label={named ? fmt(t.review.suspects.choiceName, { choice: text, value: named }) : undefined}
          onClick={() => onChoose(v)}
          className="choice compact"
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * A one-of-several answer that acts at once ("How much did you send here?": each amount, "Enter the amount", "Not my
 * payment"): the choice rows of every other question, as toggle buttons (aria-pressed) since each answer saves on the
 * spot.
 */
export function Choices<T extends string>({ label, value, options, onChoose }: { label: string; value: T | null; options: [T, ReactNode][]; onChoose: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="choices">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChoose(v)} className="choice">
          <span className="choice-dot" aria-hidden="true" />
          <span className="min-w-0">{text}</span>
        </button>
      ))}
    </div>
  );
}

/** A settled answer as one line (the report's story card; Task 6 restyles it with the report). */
export function DoneLine({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-small font-medium text-ink">
      {!plain && <CheckCircle size={20} weight="fill" aria-hidden="true" className="mt-px shrink-0 text-ok" />}
      <span>{children}</span>
    </p>
  );
}
