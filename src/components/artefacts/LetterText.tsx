import { Fragment, type ReactNode } from "react";
import { Blank } from "./Paper";

/** A run of underscores in a rendered letter ("Acknowledgement number: ______________"): a blank to fill by hand. */
const BLANKS = /(_{4,})/;

/** The letter's paragraphs: blank lines split them, a line break inside one stays ("To,\nThe Branch Manager"). */
export function letterParagraphs(text: string): string[][] {
  const paras: string[][] = [[]];
  for (const l of text.split("\n")) {
    if (l.trim() === "") {
      if (paras.at(-1)!.length) paras.push([]);
    } else paras.at(-1)!.push(l);
  }
  return paras.filter((p) => p.length);
}

function Line({ line, blankHint }: { line: string; blankHint: string }) {
  const lead = /^(Subject|Perihal):/.exec(line)?.[0];
  const rest = lead ? line.slice(lead.length) : line;
  const parts = rest.split(BLANKS);
  const body: ReactNode = parts.map((s, i) => (i % 2 === 1 ? <Blank key={i} hint={blankHint} /> : <Fragment key={i}>{s}</Fragment>));
  return lead ? (
    <>
      <b>{lead}</b>
      {body}
    </>
  ) : (
    body
  );
}

/**
 * A rendered letter (the bank letter, the police chronology) as a document: put it on `Paper` (the A4 sheet, whose type
 * it takes). The date line sits on the right, the subject line ("Subject: …") is set in the letter's bold in ink (v3
 * `.subj`), a heading in capitals ("KRONOLOGI KEJADIAN") is bold, and a run of underscores is drawn as a blank to fill
 * in by hand (never underscores). `paragraphs` keeps only the first n paragraphs, for a preview that ends at a clean
 * break. The text a user copies is unchanged.
 */
export function LetterText({ text, lang, blankHint, paragraphs, className }: { text: string; lang?: string; blankHint: string; paragraphs?: number; className?: string }) {
  const paras = letterParagraphs(text);
  const shown = paragraphs ? paras.slice(0, paragraphs) : paras;
  return (
    <div className={className ? `serif ${className}` : "serif"} lang={lang}>
      {shown.map((p, i) => {
        if (/^(Date|Tanggal):/.test(p[0]) && p.length === 1)
          return (
            <p key={i} className="date">
              {p[0]}
            </p>
          );
        return (
          <p key={i} className={/^(Subject|Perihal):/.test(p[0]) ? "subj" : undefined}>
            {p.map((line, j) => {
              const heading = j === 0 && i === 0 && line.length > 3 && line === line.toUpperCase() && /\p{Lu}/u.test(line);
              return (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {heading ? <b>{line}</b> : <Line line={line} blankHint={blankHint} />}
                </Fragment>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}
