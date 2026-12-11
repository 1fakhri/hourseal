"use client";
// How a field's value reads, and the inline editor behind "Fix this" (the checks re-run on the new value).
import { useEffect, useId, useRef, useState } from "react";
import { Check } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { SCAM_TYPES } from "@/lib/ai/schema";
import { parseTime, type CountryCode } from "@/lib/checks/crossChecks";
import { formatAmount, formatWhen } from "@/lib/case/format";
import { AI_TEXT, type ReviewField } from "@/lib/review/buildFields";
import { isoInZone, normalizeAmountInput } from "@/lib/review/model";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";

const r = t.review;

/** Identifiers a user copies or checks: set in mono (UTR and references, accounts, UPI IDs, phone numbers). */
export const MONO = new Set(["payment.ref", "suspect.upi", "suspect.account", "suspect.phone", "victim.account"]);
/** Amounts and times: Geist with tabular figures (UI gate 2 Type ruling), never mono. */
export const NUM = new Set(["payment.amount", "payment.time"]);

/** A value as the user reads it: money in the country's style, times in the case's zone. */
export function showValue(key: string, value: string, country: CountryCode, tz: string): string {
  if (!value.trim()) return "";
  if (key === "payment.amount") return formatAmount(value, country);
  if (key === "payment.time") return formatWhen(value, tz);
  return value;
}
export const displayValue = (f: ReviewField, country: CountryCode, tz: string) => showValue(f.key, f.value, country, tz);

/** Validates and normalizes a typed value for a field: [value] or [null, error]. */
export function parseInput(f: Pick<ReviewField, "key">, raw: string, country: CountryCode, tz: string): [string, null] | [null, string] {
  const v = raw.trim();
  if (f.key === "scam.type") return [v, null];
  if (!v) return [null, r.errors.empty];
  if (f.key === "payment.amount") {
    const n = normalizeAmountInput(v, country);
    return n ? [n, null] : [null, r.errors.amount[country]];
  }
  if (f.key === "payment.time") {
    const ms = parseTime(v, tz);
    return ms === null ? [null, r.errors.time] : [isoInZone(ms, tz), null];
  }
  return [v, null];
}

/** The line under an editor's label. Without a country, an amount or bank editor gets no country's example. */
function defaultHelp(key: string, country: CountryCode | undefined): string {
  if (key === "payment.time") return r.help.time;
  if (key === "payment.amount" && country) return r.help.amount[country];
  if (key === "victim.bank" && country) return r.bank.help[country];
  return r.help.text;
}

const inputCls =
  "w-full rounded-control border border-line-strong bg-surface px-4 text-[17px] text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink";

/**
 * The editor for one field, opened in place. `onSave` returns an error to show under the input, or null when the
 * value was saved. Focus goes to the input when it opens.
 */
export function InlineEdit({
  f,
  initial,
  label,
  help,
  placeholder,
  saveText = r.save,
  onSave,
  onCancel,
  rows,
  focus = true,
  country,
}: {
  f: Pick<ReviewField, "key" | "label">;
  initial: string;
  label?: string;
  help?: string;
  placeholder?: string;
  saveText?: string;
  onSave: (raw: string) => string | null;
  onCancel?: () => void;
  rows?: number;
  /** false for an editor that is open from the start (it must not steal the page's focus) */
  focus?: boolean;
  /** the case's country: the amount and bank examples follow it (U9). Needed wherever an amount or the bank is edited. */
  country?: CountryCode;
}) {
  const uid = useId();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !focus) return;
    el.focus();
    // a sentence starter: the cursor goes after it
    if ("setSelectionRange" in el && el.tagName !== "SELECT") el.setSelectionRange(el.value.length, el.value.length);
  }, [focus]);
  const helpText = help ?? defaultHelp(f.key, country);
  const describedBy = [`${uid}-help`, error ? `${uid}-err` : ""].filter(Boolean).join(" ");
  const text = AI_TEXT.has(f.key as ReviewField["key"]);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        setError(onSave(draft));
      }}
    >
      <label htmlFor={`${uid}-input`} className="text-small font-semibold text-ink">
        {label ?? fmt(r.editLabel, { label: f.label })}
      </label>
      <p id={`${uid}-help`} className="text-small text-ink-secondary">
        {helpText}
      </p>
      {f.key === "scam.type" ? (
        <select id={`${uid}-input`} ref={ref} value={draft} onChange={(ev) => setDraft(ev.target.value)} aria-describedby={describedBy} className={cn(inputCls, "min-h-12")}>
          {SCAM_TYPES.map((s) => (
            <option key={s} value={s}>
              {r.scamTypes[s]}
            </option>
          ))}
        </select>
      ) : text ? (
        <textarea
          id={`${uid}-input`}
          ref={ref}
          value={draft}
          rows={rows ?? 6}
          placeholder={placeholder}
          onChange={(ev) => setDraft(ev.target.value)}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          className={cn(inputCls, "py-3 leading-[26px]")}
        />
      ) : (
        <input
          id={`${uid}-input`}
          ref={ref}
          value={draft}
          inputMode={f.key === "payment.amount" ? "decimal" : undefined}
          placeholder={placeholder}
          onChange={(ev) => setDraft(ev.target.value)}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          className={cn(inputCls, "min-h-12", MONO.has(f.key) && "mono", NUM.has(f.key) && "tabular-nums")}
        />
      )}
      {error && (
        <p id={`${uid}-err`} role="alert" className="text-small font-medium text-mismatch">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <Button type="submit" variant="secondary" className="w-full sm:w-auto">
          <Check size={20} aria-hidden="true" />
          {saveText}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} className="w-full sm:w-auto">
            {r.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}
