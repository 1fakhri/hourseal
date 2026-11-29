"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, DownloadSimple, Info, Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { NOT_FOUND } from "@/lib/playbooks/render";
import type { RenderedField, RenderedForm } from "@/lib/playbooks/types";
import { cn } from "@/ui/cn";

const p = t.report;

/** Numbers, UPI IDs and times inside running text, set in mono (never broken). */
const NUMBERISH = /([\w.+-]+@[A-Za-z][\w-]*|(?:₹|Rp ?)?\d[\d,.:/]*\d(?: ?[AP]M)?)/g;
export function MonoNumbers({ text }: { text: string }) {
  const parts = text.split(NUMBERISH);
  return (
    <>
      {parts.map((s, i) =>
        i % 2 === 1 && (/\d{3,}|@/.test(s) || /[:₹]|Rp/.test(s)) ? (
          <span key={i} className={s.includes("@") ? "font-mono font-medium tabular-nums [overflow-wrap:anywhere]" : "mono font-medium"}>
            {s}
          </span>
        ) : (
          s
        ),
      )}
    </>
  );
}

export function CopyButton({ value, label, children, copiedText, className }: { value: string; label: string; children?: ReactNode; copiedText?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
        } catch {
          return;
        }
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      }}
      className={cn(
        "inline-flex min-h-12 shrink-0 items-center gap-2 rounded-control border border-line bg-surface px-4 text-small font-medium text-accent-ink transition-[background-color,transform] duration-150 hover:bg-accent-wash active:scale-[0.98]",
        className,
      )}
    >
      <span className="relative grid size-5 place-items-center" aria-hidden="true">
        <Copy size={20} className={cn("absolute transition-opacity duration-150", copied ? "opacity-0" : "opacity-100")} />
        <Check size={20} className={cn("absolute transition-opacity duration-150", copied ? "opacity-100" : "opacity-0")} />
      </span>
      <span aria-live="polite">{copied ? (copiedText ?? p.copied) : (children ?? p.copy)}</span>
    </button>
  );
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FieldLine({ f }: { f: RenderedField }) {
  const long = f.value.length > 80 || f.value.includes("\n");
  const mono = !long && /^[\w.+-]+@[\w-]+$|\d{5,}|^(?:₹|Rp )\d/.test(f.value);
  return (
    // an optional answer that is not there (a UPI-only case has no suspect bank) is not something to fix
    <li
      data-missing={f.missing ? (f.optional ? "optional" : "required") : undefined}
      className={cn("flex flex-col gap-2 px-4 py-3.5 md:px-5", f.missing && !f.optional && "bg-check-wash")}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-small font-medium text-ink-secondary">{f.label}</span>
        {f.optional && <span className="rounded-full bg-subtle px-2 text-caption text-ink-secondary">{p.optional}</span>}
      </div>
      <div className={cn("flex gap-3", long ? "flex-col" : "flex-wrap items-center justify-between")}>
        {f.missing && f.optional ? (
          <span className="text-small text-ink-secondary">{t.report.optionalMissing}</span>
        ) : f.missing ? (
          <span className="flex items-center gap-2 font-medium text-check">
            <Question size={20} aria-hidden="true" className="shrink-0" />
            {f.value === NOT_FOUND ? t.report.missingValue : f.value}
          </span>
        ) : (
          <span className={cn("min-w-0 select-all text-ink", mono ? cn("text-[17px] font-semibold", f.value.includes("@") ? "font-mono tabular-nums [overflow-wrap:anywhere]" : "mono") : "whitespace-pre-wrap [overflow-wrap:anywhere]", long && "text-small")}>
            {f.value}
          </span>
        )}
        {!f.missing && <CopyButton value={f.value} label={fmt(p.copyLabel, { label: f.label })} className={cn(long && "self-start")} />}
      </div>
      {f.help && <p className="text-small text-ink-secondary">{f.help}</p>}
      {f.note && (
        <p className="flex items-start gap-2 text-small text-check">
          <Info size={16} aria-hidden="true" className="mt-[3px] shrink-0" />
          <span>{f.note}</span>
        </p>
      )}
    </li>
  );
}

/** One official form, step by step in the form's own order; every value has its own copy button. */
export function FormSteps({ form, extra }: { form: RenderedForm; extra?: (stepTitle: string) => ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      {form.notes && form.notes.length > 0 && (
        <ul className="flex flex-col gap-2 rounded-panel border border-info/25 bg-info-wash p-4 text-small text-ink">
          {form.notes.map((n) => (
            <li key={n} className="flex items-start gap-2.5">
              <Info size={20} aria-hidden="true" className="mt-px shrink-0 text-info" />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
      <ol className="flex flex-col gap-5">
        {form.steps.map((s, i) => (
          <li key={s.title + i} className="flex flex-col gap-2">
            <h3 className="flex items-baseline gap-3 text-[17px] leading-[26px]">
              <span aria-hidden="true" className="mono grid size-7 shrink-0 place-items-center rounded-full bg-accent-wash text-caption font-semibold text-accent-ink">
                {i + 1}
              </span>
              <span>{s.title}</span>
            </h3>
            <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface">
              {s.fields.map((f, j) => (
                <FieldLine key={f.label + j} f={f} />
              ))}
            </ul>
            {extra?.(s.title)}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A letter to copy or download (plain text). */
export function Letter({ id, title, text, note, file }: { id: string; title: string; text: string; note: string; file: string }) {
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`}>{title}</h2>
      <p className="text-small text-ink-secondary">{note}</p>
      <div tabIndex={0} aria-label={title} className="max-h-96 overflow-y-auto rounded-panel border border-line bg-surface p-4 text-small leading-6 whitespace-pre-wrap text-ink [overflow-wrap:anywhere] md:p-5">
        {text}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <CopyButton value={text} label={p.letter.copy} copiedText={p.letter.copied}>
          {p.letter.copy}
        </CopyButton>
        <button
          type="button"
          onClick={() => downloadText(file, text)}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-small font-medium text-accent-ink transition-colors duration-150 hover:bg-accent-wash active:scale-[0.98]"
        >
          <DownloadSimple size={20} aria-hidden="true" />
          {p.letter.download}
        </button>
      </div>
    </section>
  );
}
