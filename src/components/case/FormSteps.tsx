"use client";
import { useState, type ReactNode } from "react";
import { DownloadSimple, Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import type { RenderedField, RenderedForm } from "@/lib/playbooks/types";
import { Paper } from "@/components/artefacts/Paper";
import { LetterText } from "@/components/artefacts/LetterText";
import { buttonClass } from "@/ui/Button";
import { CopyButton } from "@/ui/CopyButton";
import { cn } from "@/ui/cn";
import { STICKY_BAR } from "@/ui/client";
import { Notice } from "./step";
import { Breakable } from "./Breakable";

const p = t.report;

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

/**
 * A standalone identifier (a UPI ID, a UTR, an account number, a phone number): Mukta with tabular figures at the weight of the values round it (taste-9 ruling 5), breaking only after
 * @ . / - _ first. A number grouped by spaces ("+91 54019 27386", "7712 0100 9834 105") is one too (taste-7 ruling 3).
 */
export const isIdentifier = (v: string) =>
  !/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(v.trim()) && // a written date ("12-12-2026") is never one (R4 review M12)
  (/^[\w.+-]+@[\w-]+$/.test(v) || (/\d{5,}/.test(v) && !/\s\S+\s/.test(v)) || (/^\+?[\d -]+$/.test(v.trim()) && v.replace(/\D/g, "").length >= 8));

function Label({ f }: { f: RenderedField }) {
  return (
    <span className="fa-label">
      {f.label}
      {f.optional && <> {p.optional}</>}
    </span>
  );
}

/**
 * One answer the form asks for, as a label/value row on a rule (information, not a box): the label in ink-2, the value
 * in ink 500 (a standalone identifier in tabular figures), and the one copy pattern at the right. A required value we couldn't
 * fill has a bar in the needs ink at its edge and says what to do, with nothing to copy.
 */
function FieldLine({ f }: { f: RenderedField }) {
  if (f.kind === "do") {
    // an instruction for the user: no Copy, so it never ends up pasted into the form
    return (
      <li data-kind="do" className="fa-row" data-stack>
        <span className="flex flex-col">
          <Label f={f} />
          {/* the form's question, then what to do as a plain sentence (taste-7 ruling 4: no "Do this:" label); the
              words "Do this" stay for assistive tech, so a listener knows it is an instruction, not a value */}
          <span className="font-medium text-ink">
            <span className="sr-only">{p.doThis}. </span>
            <span>{f.value}</span>
          </span>
          {f.help && <span className="fa-note">{f.help}</span>}
        </span>
      </li>
    );
  }
  const long = f.value.length > 80 || f.value.includes("\n");
  const amount = /^(?:₹|Rp )\d/.test(f.value);
  const mono = !long && !amount && isIdentifier(f.value);
  const stack = long && !f.sameAs && !f.missing;
  return (
    // an optional answer that is not there (a UPI-only case has no suspect bank) is not something to fix
    <li data-missing={f.missing ? (f.optional ? "optional" : "required") : undefined} data-stack={stack || undefined} className="fa-row">
      <span className="flex min-w-0 flex-col">
        <Label f={f} />
        {f.missing && f.optional ? (
          <span className="fa-note">{p.optionalMissing}</span>
        ) : f.missing ? (
          <span className="flex items-start gap-2 font-medium text-needs">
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
                <a href="#story" className="link -my-3 inline-flex min-h-12 items-center">
                  {p.story.goRead}
                </a>
              </span>
            ) : (
              p.missingValue
            )}
          </span>
        ) : f.sameAs ? (
          <span className="fa-note">{fmt(p.sameAs, { form: f.sameAs })}</span>
        ) : (
          <span className={cn("fa-value select-all", mono ? "id" : amount ? "num" : long && "fa-long")}>
            {/* an identifier breaks after its @ . / - _ first (U6 item 5); Copy still copies exactly the value */}
            {mono ? <Breakable value={f.value} /> : f.value}
          </span>
        )}
        {/* how to find a value: only while there is none to copy (UI gate 2, m8) */}
        {f.help && (f.missing || !f.value.trim()) && <span className="fa-note">{f.help}</span>}
        {f.note && (
          <span className="mt-1 flex items-start gap-2 text-small text-needs">
            <Question size={18} aria-hidden="true" className="mt-[2px] shrink-0" />
            <span>{f.note}</span>
          </span>
        )}
      </span>
      {!f.missing && <CopyButton text={f.value} what={f.label} />}
    </li>
  );
}

/**
 * One official form, step by step in the form's own order: each step's answers as rows, each value with its own Copy.
 * A step is set as its number (from its place in the form), then its name: no "Step 1:" colon label (taste-7 ruling 4).
 * `extra(n)`: anything to show under a step (its number on the form).
 */
export function FormSteps({ form, extra }: { form: RenderedForm; extra?: (step: number) => ReactNode }) {
  return (
    <div className="flex flex-col gap-8">
      {form.notes && form.notes.length > 0 && (
        <ul className="flex flex-col gap-2 text-small text-ink-2">
          {form.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <ol className="flex flex-col gap-8">
        {form.steps.map((s, i) => {
          // a record sealed before the number was kept may still title a step "Step 1: …": set it the same way
          const old = /^Step (\d+):\s*(.*)$/.exec(s.title);
          const n = s.n ?? (old ? Number(old[1]) : i + 1);
          return (
            <li key={s.title + i} className="flex flex-col gap-3">
              <h3 className="fa-step">
                <span>
                  <span className="sr-only">{p.stepWord} </span>
                  {n}
                </span>
                <span>{titleParts(old ? old[2] : s.title).main}</span>
              </h3>
              {titleParts(old ? old[2] : s.title).aside && <p className="fa-step-sub">{titleParts(old ? old[2] : s.title).aside}</p>}
              <ul className="fa">
                {s.fields.map((f, j) => (
                  <FieldLine key={f.label + j} f={f} />
                ))}
              </ul>
              {extra?.(n)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * A letter on paper, in its own serif, to copy or download as a print-ready PDF. What it still needs from the user is
 * a note above it; the blanks are drawn as blanks to fill by hand.
 */
/**
 * A title's parenthesised part said on its own quiet line under the heading, never in it (taste-10 ruling 7):
 * "Data Korban (Victim)" is the heading "Data Korban" over "Victim". The letter PDFs keep
 * the playbook's title as it is.
 */
export function titleParts(title: string): { main: string; aside?: string } {
  const m = /^(.*?)\s*\(([^()]+)\)\s*(.*)$/.exec(title);
  if (!m || !m[1].trim()) return { main: title };
  const aside = m[2].trim();
  return { main: `${m[1]} ${m[3]}`.trim(), aside: aside.includes(".") ? aside : aside.charAt(0).toUpperCase() + aside.slice(1) };
}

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
    <section aria-labelledby={`${id}-title`} data-letter-section={id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`}>{titleParts(title).main}</h2>
        {titleParts(title).aside && <p className="font-medium text-ink">{titleParts(title).aside}</p>}
        {note && <p className="text-small text-ink-2">{note}</p>}
      </div>
      {needs.length > 0 && (
        <Notice tone="check">
          <p className="font-semibold">{p.letter.needsTitle}</p>
          <p className="text-small">{p.letter.needsBody}</p>
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5 text-small">
            {needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Notice>
      )}
      <Paper role="document" aria-label={title} data-letter={id}>
        <LetterText text={text} lang={lang} blankHint={p.letter.blankHint} />
      </Paper>
      {blocked && (
        <p id={`${id}-blocked`} className="flex flex-wrap items-center gap-x-2 text-small font-medium text-needs">
          {blocked}
          <a href="#story" className="link inline-flex min-h-12 items-center">
            {p.story.goRead}
          </a>
        </p>
      )}
      {/* on a phone this row is the sticky action while the letter is on screen (taste-8 ruling 12): the page's own sticky
          bar ("Call 1930") steps aside for it (ReportScreen), and it settles here at the letter's end */}
      <div data-letter-actions className={cn("flex flex-row flex-wrap items-center gap-x-6 gap-y-2", STICKY_BAR)}>
        <CopyButton text={text} label={p.letter.copy} what={p.letter.what} disabled={!!blocked} describedBy={blocked ? `${id}-blocked` : undefined} />
        <button
          type="button"
          onClick={download}
          aria-describedby={blocked ? `${id}-blocked` : undefined}
          disabled={pdf === "building" || !!blocked}
          aria-label={fmt(p.letter.downloadLabel, { title })}
          className={buttonClass({ variant: "secondary", size: "sm" })}
        >
          <DownloadSimple size={20} aria-hidden="true" />
          {pdf === "building" ? p.letter.building : p.letter.download}
        </button>
      </div>
      {pdf === "error" && (
        <p role="alert" className="text-small font-medium text-red">
          {p.letter.pdfError}
        </p>
      )}
    </section>
  );
}
