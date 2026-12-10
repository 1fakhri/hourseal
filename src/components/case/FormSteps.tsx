"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowCircleRight, Check, Copy, DownloadSimple, Info, NotePencil, Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { RenderedField, RenderedForm } from "@/lib/playbooks/types";
import { buttonClass } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Breakable } from "./Breakable";

const p = t.report;

/**
 * UPI IDs and long reference or account numbers inside running text, set in mono and never broken. Amounts and times
 * stay in the sentence's own font, so a line reads smoothly out loud (the 1930 script).
 */
const NUMBERISH = /([\w.+-]+@[A-Za-z][\w-]*|X*\d[\dX ]{6,}\d)/g;
const isIdent = (s: string) => s.includes("@") || s.replace(/[^\dX]/g, "").length >= 8;
export function MonoNumbers({ text }: { text: string }) {
  const parts = text.split(NUMBERISH);
  return (
    <>
      {parts.map((s, i) =>
        i % 2 === 1 && isIdent(s) ? (
          // in a sentence an identifier moves to the next line whole (the space before it is the break), and breaks
          // only when it is longer than a line: a <wbr> here split "secure. / helpdesk.mh@okaxis" in the 1930 script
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

export function CopyButton({
  value,
  label,
  children,
  copiedText,
  className,
  disabled,
  describedBy,
}: {
  value: string;
  label: string;
  children?: ReactNode;
  copiedText?: string;
  className?: string;
  disabled?: boolean;
  describedBy?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      aria-describedby={describedBy}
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
        buttonClass({ variant: "secondary", size: "sm" }),
        "shrink-0 disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100",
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

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function FieldLine({ f }: { f: RenderedField }) {
  if (f.kind === "do") {
    // an instruction for the user: a distinct row with no Copy button, so it never ends up pasted into the form
    return (
      <li data-kind="do" className="flex flex-col gap-2 bg-subtle/60 px-4 py-3.5 md:px-5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-small font-medium text-ink-secondary">{f.label}</span>
          {f.optional && <span className="rounded-full bg-surface px-2 text-caption text-ink-secondary">{p.optional}</span>}
        </div>
        <p className="flex items-start gap-2.5 text-ink">
          <ArrowCircleRight size={20} aria-hidden="true" className="mt-[3px] shrink-0 text-accent-ink" />
          <span>
            <span className="font-semibold">{p.doThis}</span>
            <span aria-hidden="true">: </span>
            <span>{f.value}</span>
          </span>
        </p>
        {f.help && <p className="text-small text-ink-secondary">{f.help}</p>}
      </li>
    );
  }
  const long = f.value.length > 80 || f.value.includes("\n");
  // identifiers in mono; an amount or a time in Geist with tabular figures (UI gate 2 Type ruling)
  const amount = /^(?:₹|Rp )\d/.test(f.value);
  const mono = !long && !amount && /^[\w.+-]+@[\w-]+$|\d{5,}/.test(f.value);
  const stack = long && !f.sameAs;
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
      <div className={cn("flex gap-3", stack ? "flex-col" : "flex-wrap items-center justify-between")}>
        {f.missing && f.optional ? (
          <span className="text-small text-ink-secondary">{p.optionalMissing}</span>
        ) : f.missing ? (
          <span className="flex items-start gap-2 font-medium text-check">
            <Question size={20} aria-hidden="true" className="mt-[3px] shrink-0" />
            {f.value ? (
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{f.value}</span>
            ) : f.masked ? (
              <span>{fmt(p.maskedValue[f.masked.role], { last: f.masked.last })}</span>
            ) : f.leftOut ? (
              <span>{p.story.leftOutField}</span>
            ) : f.unread ? (
              <span>
                {p.story.unread}{" "}
                <a href="#story" className="-my-3 inline-flex min-h-12 items-center text-accent-ink underline underline-offset-2">
                  {p.story.goRead}
                </a>
              </span>
            ) : (
              p.missingValue
            )}
          </span>
        ) : f.sameAs ? (
          <span className="text-ink-secondary">{fmt(p.sameAs, { form: f.sameAs })}</span>
        ) : (
          <span
            className={cn(
              "min-w-0 select-all text-ink",
              mono
                ? cn("text-[17px] font-semibold", f.value.includes("@") ? "font-mono tabular-nums [overflow-wrap:anywhere]" : "mono")
                : amount && !long
                  ? "num text-[17px] font-semibold"
                  : "whitespace-pre-wrap tabular-nums [overflow-wrap:anywhere]",
              long && "text-small",
            )}
          >
            {/* an identifier breaks after its @ . / - _ first (U6 item 5); Copy still copies exactly the value */}
            {mono ? <Breakable value={f.value} /> : f.value}
          </span>
        )}
        {!f.missing && <CopyButton value={f.value} label={fmt(p.copyLabel, { label: f.label })} className={cn(stack && "self-start")} />}
      </div>
      {/* how to find a value: only while there is none to copy (UI gate 2, m8) */}
      {f.help && (f.missing || !f.value.trim()) && <p className="text-small text-ink-secondary">{f.help}</p>}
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
              <span aria-hidden="true" className="tabular-nums grid size-7 shrink-0 place-items-center rounded-full bg-accent-wash text-caption font-semibold text-accent-ink">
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

/** A letter to copy, or download as a print-ready PDF. What it still needs from the user is listed above it. */
export function Letter({
  id,
  title,
  text,
  note,
  needs,
  file,
  lang,
  blocked,
}: {
  id: string;
  title: string;
  text: string;
  note: string;
  needs: string[];
  file: string;
  lang: "en" | "id";
  /** why the letter can't be copied or downloaded yet (it carries text the user has not read) */
  blocked?: string;
}) {
  const [pdf, setPdf] = useState<"idle" | "building" | "error">("idle");
  async function download() {
    setPdf("building");
    try {
      const { buildLetterPdf } = await import("@/lib/pack/letterPdf");
      downloadBlob(`${file}.pdf`, await buildLetterPdf({ title, text, lang }));
      setPdf("idle");
    } catch {
      setPdf("error");
    }
  }
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`}>{title}</h2>
      {note && <p className="text-small text-ink-secondary">{note}</p>}
      {needs.length > 0 && (
        <div className="flex flex-col gap-2 rounded-panel border border-check/30 bg-check-wash p-4 md:p-5">
          <p className="flex items-center gap-2 font-semibold text-ink">
            <NotePencil size={20} aria-hidden="true" className="shrink-0 text-check" />
            {p.letter.needsTitle}
          </p>
          <p className="text-small text-ink">{p.letter.needsBody}</p>
          <ul className="flex list-disc flex-col gap-1 pl-9 text-small text-ink">
            {needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
      <div
        tabIndex={0}
        aria-label={title}
        lang={lang}
        className="max-h-96 overflow-y-auto rounded-panel border border-line bg-surface p-4 text-small leading-6 whitespace-pre-wrap text-ink [overflow-wrap:anywhere] md:p-5"
      >
        {text}
      </div>
      {blocked && (
        <p id={`${id}-blocked`} className="flex flex-wrap items-center gap-x-2 text-small font-medium text-check">
          {blocked}
          <a href="#story" className="inline-flex min-h-12 items-center rounded-control px-2 text-accent-ink underline-offset-2 hover:underline">
            {p.story.goRead}
          </a>
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <CopyButton value={text} label={p.letter.copy} copiedText={p.letter.copied} disabled={!!blocked} describedBy={blocked ? `${id}-blocked` : undefined}>
          {p.letter.copy}
        </CopyButton>
        <button
          type="button"
          onClick={download}
          aria-describedby={blocked ? `${id}-blocked` : undefined}
          disabled={pdf === "building" || !!blocked}
          aria-label={fmt(p.letter.downloadLabel, { title })}
          className={cn(buttonClass({ variant: "secondary", size: "sm" }), "disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100")}
        >
          <DownloadSimple size={20} aria-hidden="true" />
          {pdf === "building" ? p.letter.building : p.letter.download}
        </button>
      </div>
      {pdf === "error" && (
        <p role="alert" className="text-small font-medium text-mismatch">
          {p.letter.pdfError}
        </p>
      )}
    </section>
  );
}
