"use client";
import { useState, type ReactNode } from "react";
import { fmt, t } from "@/i18n";
import type { RenderedField, RenderedForm } from "@/lib/playbooks/types";
import { Paper } from "@/components/artefacts/Paper";
import { LetterText } from "@/components/artefacts/LetterText";
import { buttonClass } from "@/ui/Button";
import { CopyButton } from "@/ui/CopyButton";
import { cn } from "@/ui/cn";
import { STICKY_BAR } from "@/ui/client";
import { Icon } from "@/ui/Icon";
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
 * A standalone identifier (a UPI ID, a UTR, an account number, a phone number): set in IBM Plex Mono in the summary
 * rows (v3 `.mono`), breaking only after @ . / - _ first. A number grouped by spaces ("+91 54019 27386", "7712 0100 9834
 * 105") is one too (taste-7 ruling 3).
 */
export const isIdentifier = (v: string) =>
  !/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(v.trim()) && // a written date ("12-12-2026") is never one (R4 review M12)
  (/^[\w.+-]+@[\w-]+$/.test(v) || (/\d{5,}/.test(v) && !/\s\S+\s/.test(v)) || (/^\+?[\d -]+$/.test(v.trim()) && v.replace(/\D/g, "").length >= 8));

function Label({ f }: { f: RenderedField }) {
  return (
    <dt>
      {f.label}
      {f.optional && <> {p.optional}</>}
    </dt>
  );
}

/** Why a value is not there, in words with the alert icon (never a bar or a tinted box, taste-8 ruling 3). */
function Needs({ children }: { children: ReactNode }) {
  return (
    <span className="needs">
      <Icon name="alert" size={16} />
      <span>{children}</span>
    </span>
  );
}

/** A check the value still needs ("Check the bank matches this account."), whatever the row's state. */
function Note({ f }: { f: RenderedField }) {
  return f.note ? (
    <span className="src">
      <Needs>{f.note}</Needs>
    </span>
  ) : null;
}

/**
 * One answer the form asks for, as a v3 summary row (`dl.summary`): the label, the value with where it comes from or
 * what to do under it, and Copy at the right. An identifier is mono, an amount keeps its figures together, a long text
 * keeps its lines. A required value we couldn't fill says what to do, with nothing to copy; an instruction ("Choose …")
 * has no Copy either, so it never ends up pasted into the form.
 */
function Row({ f }: { f: RenderedField }) {
  if (f.kind === "do")
    return (
      <div data-row data-kind="do">
        <Label f={f} />
        <dd>
          {/* the form's question, then what to do as a plain sentence (taste-7 ruling 4: no "Do this:" label); the words
              "Do this" stay for assistive tech, so a listener knows it is an instruction, not a value */}
          <span className="sr-only">{p.doThis}. </span>
          <span>{f.value}</span>
          {f.help && <span className="src">{f.help}</span>}
        </dd>
      </div>
    );
  const long = f.value.length > 80 || f.value.includes("\n");
  const amount = /^(?:₹|Rp )\d/.test(f.value);
  const mono = !long && !amount && isIdentifier(f.value);
  return (
    // an optional answer that is not there (a UPI-only case has no suspect bank) is not something to fix
    <div data-row data-missing={f.missing ? (f.optional ? "optional" : "required") : undefined}>
      <Label f={f} />
      {f.missing && f.optional ? (
        <dd className="pending">
          {p.optionalMissing}
          {f.help && <span className="src">{f.help}</span>}
          <Note f={f} />
        </dd>
      ) : f.missing ? (
        <dd>
          <Needs>
            {f.value ? (
              <span className="whitespace-pre-wrap">{f.value}</span>
            ) : f.masked ? (
              fmt(p.maskedValue[f.masked.role], { last: f.masked.last })
            ) : f.leftOut ? (
              p.story.leftOutField
            ) : f.unread ? (
              <>
                {p.story.unread}{" "}
                <a href="#story" className="link -my-3 inline-flex min-h-12 min-w-12 items-center">
                  {p.story.goRead}
                </a>
              </>
            ) : (
              p.missingValue
            )}
          </Needs>
          {/* how to find a value: only while there is none to copy (UI gate 2, m8) */}
          {f.help && <span className="src">{f.help}</span>}
          <Note f={f} />
        </dd>
      ) : (
        <dd>
          {f.sameAs ? (
            <span className="text-ink-2">{fmt(p.sameAs, { form: f.sameAs })}</span>
          ) : (
            <span className={cn("select-all", mono ? "mono" : amount ? "num" : long && "long")}>
              {/* an identifier breaks after its @ . / - _ first (U6 item 5); Copy still copies exactly the value */}
              {mono ? <Breakable value={f.value} /> : f.value}
            </span>
          )}
          {f.help && !f.value.trim() && <span className="src">{f.help}</span>}
          <Note f={f} />
        </dd>
      )}
      {/* Copy in a dd of its own: a dl's group holds only dt and dd (axe definition-list) */}
      {!f.missing && (
        <dd className="act">
          <CopyButton text={f.value} what={f.label} />
        </dd>
      )}
    </div>
  );
}

/** A title's parts on screen: "Data Korban (Victim)" is "Data Korban" with "Victim" after it in ink-3. */
function StepTitle({ title }: { title: string }) {
  const { main, aside } = titleParts(title);
  return (
    <>
      {main}
      {aside && <span> {aside}</span>}
    </>
  );
}

/**
 * One official form in its own order, each step's answers as summary rows. `numbered` (the IASC wizard, report-id.html):
 * `ol.formsteps`, each step headed "Step n" then its name with the English after it. Otherwise (the India portal,
 * report-in.html) each step is a plain h3 section ("Transaction details"). The form's notes come first.
 * `extra(n)`: anything to show under a step (its number on the form).
 */
export function FormSteps({ form, extra, numbered = true }: { form: RenderedForm; extra?: (step: number) => ReactNode; numbered?: boolean }) {
  const steps = form.steps.map((s, i) => {
    // a record sealed before the number was kept may still title a step "Step 1: …": set it the same way
    const old = /^Step (\d+):\s*(.*)$/.exec(s.title);
    return { n: s.n ?? (old ? Number(old[1]) : i + 1), title: old ? old[2] : s.title, fields: s.fields };
  });
  const rows = (fields: RenderedField[]) => (
    <dl className="summary">
      {fields.map((f, j) => (
        <Row key={f.label + j} f={f} />
      ))}
    </dl>
  );
  return (
    <div className="form-steps">
      {form.notes && form.notes.length > 0 && <p className="small form-note">{form.notes.join(" ")}</p>}
      {numbered ? (
        <ol className="formsteps">
          {steps.map((s, i) => (
            <li key={s.title + i}>
              <div className="fs-h">
                <span className="k">{fmt(p.stepN, { n: s.n })}</span>
                <h3>
                  <StepTitle title={s.title} />
                </h3>
              </div>
              {rows(s.fields)}
              {extra?.(s.n)}
            </li>
          ))}
        </ol>
      ) : (
        steps.map((s, i) => (
          <div key={s.title + i} className="form-sec">
            <h3 className="form-sec-h">
              <StepTitle title={s.title} />
            </h3>
            {rows(s.fields)}
            {extra?.(s.n)}
          </div>
        ))
      )}
    </div>
  );
}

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

/**
 * A letter as a report block (report-in.html Step 3): its head ("Step 3", the heading), what it still needs from the
 * user, then the letter on an A4 sheet on a canvas well, in full (the PDF is the same text), and its own Copy and
 * Download. On a phone that row is the sticky action while the letter fills the screen (taste-8 ruling 12; the report's
 * action bar steps aside for it), and settles at the letter's end. `anchor`: the block's id for the documents' tab row.
 */
export function Letter({
  id,
  title,
  heading,
  step,
  anchor,
  text,
  note,
  needs,
  file,
  lang,
  blocked,
}: {
  id: string;
  title: string;
  /** the block's heading (the bank letter's "Send the letter to your bank by Wed 25 Nov"); default the title's main part */
  heading?: string;
  /** the block's number on the report ("Step 3") */
  step?: number;
  anchor?: string;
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
  const { main, aside } = titleParts(title);
  return (
    <section id={anchor} aria-labelledby={`${id}-title`} data-letter-section={id} className="hs-block">
      <div className="block-head">
        <div>
          {step !== undefined && <p className="label">{fmt(p.stepN, { n: step })}</p>}
          <h2 id={`${id}-title`} className="app-h2">
            {heading ?? main}
          </h2>
          {!heading && aside && <p className="small">{aside}</p>}
        </div>
      </div>
      {needs.length > 0 && (
        <Notice tone="check" className="letter-needs">
          <p className="font-semibold">{p.letter.needsTitle}</p>
          <p>{p.letter.needsBody}</p>
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">
            {needs.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="a4-well">
        <Paper role="document" aria-label={title} data-letter={id}>
          <div className="a4-head">
            <span>{main}</span>
          </div>
          <LetterText text={text} lang={lang} blankHint={p.letter.blankHint} />
        </Paper>
      </div>
      {note && <p className="small block-foot">{note}</p>}
      {blocked && (
        <p id={`${id}-blocked`} className="letter-blocked">
          <Icon name="alert" size={16} />
          <span>
            {blocked}{" "}
            <a href="#story" className="link -my-3 inline-flex min-h-12 min-w-12 items-center">
              {p.story.goRead}
            </a>
          </span>
        </p>
      )}
      <div data-letter-actions className={cn("letter-acts", STICKY_BAR)}>
        <CopyButton text={text} label={p.letter.copy} what={p.letter.what} disabled={!!blocked} describedBy={blocked ? `${id}-blocked` : undefined} />
        <button
          type="button"
          onClick={download}
          aria-describedby={blocked ? `${id}-blocked` : undefined}
          disabled={pdf === "building" || !!blocked}
          aria-label={fmt(p.letter.downloadLabel, { title })}
          className={buttonClass({ variant: "line", size: "sm" })}
        >
          <Icon name="download" size={16} />
          {pdf === "building" ? p.letter.building : p.letter.download}
        </button>
      </div>
      {pdf === "error" && (
        <p role="alert" className="field-error">
          {p.letter.pdfError}
        </p>
      )}
    </section>
  );
}
