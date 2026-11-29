"use client";
import { useId, useRef, useState, type ReactNode } from "react";
import { CaretDown, Check, CheckCircle, ChatsCircle, PencilSimple, Question, Receipt, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { SCAM_TYPES } from "@/lib/ai/schema";
import type { ChatMessage } from "@/lib/chat/parse";
import { parseTime, type CountryCode } from "@/lib/checks/crossChecks";
import { formatAmount, formatClock, formatWhen } from "@/lib/case/format";
import { AI_TEXT, type ReviewField } from "@/lib/review/buildFields";
import { isoInZone, normalizeAmountInput } from "@/lib/review/model";
import { Button } from "@/ui/Button";
import { StatusBadge } from "@/ui/StatusBadge";
import { cn } from "@/ui/cn";

const r = t.review;

const MONO = new Set(["payment.amount", "payment.time", "payment.ref", "suspect.upi", "suspect.account", "suspect.phone", "victim.account"]);

/** The value as the user reads it: money in the country's style, times in the case's zone. */
export function displayValue(f: ReviewField, country: CountryCode, tz: string): string {
  if (!f.value.trim()) return "";
  if (f.key === "payment.amount") return formatAmount(f.value, country);
  if (f.key === "payment.time") return formatWhen(f.value, tz);
  return f.value;
}

export type FieldActions = {
  onConfirm: (f: ReviewField) => void;
  onUndo: (f: ReviewField) => void;
  /** null: the value is valid and saved; a string: the error to show under the input */
  onSave: (f: ReviewField, value: string) => string | null;
  onKeep: (f: ReviewField) => void;
  onRemove: (f: ReviewField) => void;
  onSelect: (f: ReviewField) => void;
};

function SourceChip({ f, messages, tz }: { f: ReviewField; messages: Map<string, ChatMessage>; tz: string }) {
  const s = f.source;
  const [Icon, text] =
    s.kind === "receipt"
      ? [Receipt, r.source.receipt]
      : s.kind === "chat"
        ? [ChatsCircle, fmt(r.source.chat, { time: messages.get(s.messageId) ? formatClock(messages.get(s.messageId)!.at, tz) : "" })]
        : [UserCircle, f.value.trim() ? r.source.user : r.source.none];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong/50 bg-surface px-2.5 py-0.5 text-caption font-medium text-ink-secondary">
      <Icon size={16} aria-hidden="true" />
      {text}
    </span>
  );
}

/**
 * One extracted field: label, value (mono for numbers), where it came from, its check status with the reason in
 * plain words, and the actions: "Matches the screenshot" for numbers, Edit (the checks re-run), keep/remove for
 * a suspect the AI was unsure of, and the source (desktop: in the side pane; mobile: an expander).
 */
export function FieldRow({
  f,
  country,
  tz,
  messages,
  needsConfirm,
  needsReview,
  edited,
  selected,
  actions,
  source,
  pinned = false,
  removable = false,
}: {
  f: ReviewField;
  country: CountryCode;
  tz: string;
  messages: Map<string, ChatMessage>;
  needsConfirm: boolean;
  needsReview: boolean;
  edited: boolean;
  selected: boolean;
  actions: FieldActions;
  source: ReactNode;
  pinned?: boolean;
  /** a suspect: "Not the scammer's — remove" (with Undo) */
  removable?: boolean;
}) {
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const editBtn = useRef<HTMLButtonElement>(null);
  const shown = displayValue(f, country, tz);
  const mono = MONO.has(f.key);
  const emptyBank = f.key === "victim.bank" && !f.value.trim();
  const editable = f.key !== "receipt.dropped";

  const start = () => {
    setDraft(f.key === "scam.type" ? (f.code ?? "other") : shown);
    setError(null);
    setEditing(true);
  };
  const save = () => {
    const err = actions.onSave(f, draft);
    if (err) return setError(err);
    setEditing(false);
    setJustSaved(true);
    requestAnimationFrame(() => editBtn.current?.focus());
  };

  const tone =
    f.status === "mismatch" && !f.confirmed
      ? "border-mismatch/35 bg-mismatch-wash"
      : needsReview || (f.status === "needs-check" && needsConfirm && !f.confirmed)
        ? "border-check/35 bg-surface"
        : "border-line bg-surface";

  return (
    <article
      aria-labelledby={`${uid}-label`}
      data-field={f.id}
      className={cn("flex flex-col gap-3 rounded-panel border p-4 transition-colors duration-150 md:p-5", tone, selected && "lg:outline-2 lg:outline-offset-2 lg:outline-accent")}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={`${uid}-label`} className="text-small font-medium text-ink-secondary">
            {f.label}
          </h3>
          {!editing && !emptyBank && (
            <p className={cn("min-w-0 text-ink", mono ? cn("text-[17px] font-semibold leading-7 sm:text-[19px]", f.value.includes("@") ? "font-mono tabular-nums [overflow-wrap:anywhere]" : "mono") : AI_TEXT.has(f.key) ? "whitespace-pre-line text-[17px] leading-[26px]" : "text-[17px] font-medium leading-[26px]")}>
              {shown || <span className="font-normal text-ink-secondary">{r.source.none}</span>}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {f.confirmed && needsConfirm ? (
            <StatusBadge status="ok" label={r.status.confirmed} />
          ) : edited && !needsConfirm ? (
            <StatusBadge status="info" label={r.status.edited} />
          ) : f.status !== "ok" || needsConfirm ? (
            <StatusBadge status={f.status} label={r.status[f.status]} />
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SourceChip f={f} messages={messages} tz={tz} />
        {edited && needsConfirm && (
          <span className="inline-flex items-center gap-1 text-caption font-medium text-info">
            <PencilSimple size={16} aria-hidden="true" />
            {r.status.edited}
          </span>
        )}
      </div>

      {f.reason && !(f.confirmed && (f.status === "ok" || AI_TEXT.has(f.key))) && (
        <p className={cn("text-small font-medium", f.status === "mismatch" ? "text-mismatch" : "text-check")}>{f.reason}</p>
      )}
      {f.notes && f.notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-small text-ink-secondary">
          {f.notes.map((n) => (
            <li key={n} className="flex items-start gap-2">
              <Question size={16} aria-hidden="true" className="mt-[3px] shrink-0" />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}

      {needsReview && (
        <div className="flex flex-col gap-3 rounded-control border border-check/30 bg-check-wash p-3.5">
          <div className="flex flex-col gap-0.5">
            <p className="font-medium text-ink">{r.needsReview.question}</p>
            <p className="text-small text-ink">{r.needsReview.body}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="secondary" onClick={() => actions.onKeep(f)} className="w-full sm:w-auto">
              <Check size={20} aria-hidden="true" />
              {r.needsReview.keep}
            </Button>
            <Button variant="ghost" onClick={() => actions.onRemove(f)} className="w-full sm:w-auto">
              {r.needsReview.remove}
            </Button>
          </div>
        </div>
      )}

      {(editing || emptyBank) && (
        <EditForm
          f={f}
          uid={uid}
          draft={draft}
          setDraft={setDraft}
          error={error}
          onSave={save}
          onCancel={
            emptyBank
              ? undefined
              : () => {
                  setEditing(false);
                  requestAnimationFrame(() => editBtn.current?.focus());
                }
          }
        />
      )}

      {justSaved && needsConfirm && !f.confirmed && !editing && (
        <p role="status" className="text-small text-info">
          {r.afterEdit}
        </p>
      )}

      {!editing && !emptyBank && (
        <div className="flex flex-wrap items-center gap-2">
          {needsConfirm &&
            (f.confirmed ? (
              <Button variant="ghost" className="px-3" aria-label={fmt(r.undoLabel, { label: f.label })} onClick={() => actions.onUndo(f)}>
                {r.undo}
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={!f.value.trim()}
                aria-label={fmt(AI_TEXT.has(f.key) ? r.confirmReadLabel : r.confirmLabel, { label: f.label })}
                onClick={() => {
                  setJustSaved(false);
                  actions.onConfirm(f);
                }}
                className="w-full sm:w-auto"
              >
                <CheckCircle size={20} aria-hidden="true" />
                {AI_TEXT.has(f.key) ? r.confirmRead : r.confirm}
              </Button>
            ))}
          {removable && !needsReview && (
            <Button variant="ghost" className="px-3" aria-label={fmt(r.removeLabel, { value: shown || f.label })} onClick={() => actions.onRemove(f)}>
              {r.remove}
            </Button>
          )}
          {editable && (
            <Button ref={editBtn} variant="ghost" className="px-3" aria-label={fmt(r.editLabel, { label: f.label })} onClick={start}>
              <PencilSimple size={20} aria-hidden="true" />
              {r.edit}
            </Button>
          )}
          <span className="hidden lg:contents">
            <Button variant="ghost" className="px-3" aria-label={fmt(r.viewSourceLabel, { label: f.label })} aria-pressed={selected} onClick={() => actions.onSelect(f)}>
              {r.viewSource}
            </Button>
          </span>
          <Button
            variant="ghost"
            className="px-3 lg:hidden"
            aria-expanded={showSource}
            aria-controls={`${uid}-src`}
            onClick={() => setShowSource((v) => !v)}
          >
            <CaretDown size={20} aria-hidden="true" className={cn("transition-transform duration-150", showSource && "rotate-180")} />
            {showSource ? r.hideSource : r.showSource}
          </Button>
        </div>
      )}
      <div id={`${uid}-src`} hidden={!showSource} className="border-t border-line pt-3 lg:hidden">
        {showSource && source}
      </div>
      {pinned && <span className="sr-only">{r.attention}</span>}
    </article>
  );
}

function EditForm({
  f,
  uid,
  draft,
  setDraft,
  error,
  onSave,
  onCancel,
}: {
  f: ReviewField;
  uid: string;
  draft: string;
  setDraft: (v: string) => void;
  error: string | null;
  onSave: () => void;
  onCancel?: () => void;
}) {
  const help = f.key === "payment.amount" ? r.help.amount : f.key === "payment.time" ? r.help.time : f.key === "victim.bank" ? r.bank.help : r.help.text;
  const describedBy = [`${uid}-help`, error ? `${uid}-err` : ""].filter(Boolean).join(" ");
  const input = "w-full rounded-control border border-line-strong bg-surface px-4 text-[17px] text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink";
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSave();
      }}
    >
      <label htmlFor={`${uid}-input`} className="text-small font-semibold text-ink">
        {f.key === "victim.bank" ? r.bank.add : fmt(r.editLabel, { label: f.label })}
      </label>
      <p id={`${uid}-help`} className="text-small text-ink-secondary">
        {help}
      </p>
      {f.key === "scam.type" ? (
        <select id={`${uid}-input`} value={draft} onChange={(ev) => setDraft(ev.target.value)} aria-describedby={describedBy} className={cn(input, "min-h-12")}>
          {SCAM_TYPES.map((s) => (
            <option key={s} value={s}>
              {r.scamTypes[s]}
            </option>
          ))}
        </select>
      ) : AI_TEXT.has(f.key) ? (
        <textarea id={`${uid}-input`} value={draft} rows={f.key === "scam.timeline" ? 8 : 6} onChange={(ev) => setDraft(ev.target.value)} aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={cn(input, "py-3 leading-[26px]")} />
      ) : (
        <input
          id={`${uid}-input`}
          value={draft}
          inputMode={f.key === "payment.amount" ? "decimal" : undefined}
          placeholder={f.key === "victim.bank" ? r.bank.placeholder : undefined}
          onChange={(ev) => setDraft(ev.target.value)}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          className={cn(input, "min-h-12", MONO.has(f.key) && "mono")}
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
          {r.save}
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

/** Validates and normalizes a typed value for a field: [value] or [null, error]. */
export function parseInput(f: ReviewField, raw: string, country: CountryCode, tz: string): [string, null] | [null, string] {
  const v = raw.trim();
  if (f.key === "scam.type") return [v, null];
  if (!v) return [null, r.errors.empty];
  if (f.key === "payment.amount") {
    const n = normalizeAmountInput(v, country);
    return n ? [n, null] : [null, r.errors.amount];
  }
  if (f.key === "payment.time") {
    const ms = parseTime(v, tz);
    return ms === null ? [null, r.errors.time] : [isoInZone(ms, tz), null];
  }
  return [v, null];
}
