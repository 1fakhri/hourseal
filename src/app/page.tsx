import { t } from "@/i18n";
import { Paper, PaperFoot } from "@/components/artefacts/Paper";
import { CatchFigure } from "@/components/landing/CatchFigure";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { ButtonLink, TextLink } from "@/ui/ButtonLink";
import { landingLetter, landingReceipt } from "@/lib/demo/landing";

const k = t.landing;
/** The stamp on the letter preview: the mockup's sample pack hash (a picture only; the landing seals nothing). */
const SAMPLE_HASH = "9f2c4e1ab7d03e6f58c1a2b94d7e0f13c6a85b2e4f91d07a3be6c25f8d140e79";

/** The letter's first lines as paragraphs (blank lines between them; a line break inside one, as in "To,"). */
function LetterLines({ lines }: { lines: string[] }) {
  const paras: string[][] = [[]];
  for (const l of lines) {
    if (l.trim() === "") {
      if (paras.at(-1)!.length) paras.push([]);
    } else paras.at(-1)!.push(l);
  }
  return (
    <div className="serif">
      {paras
        .filter((p) => p.length)
        .map((p, i) => {
          const head = p[0];
          // no date on the preview (R4 review M4): the sample's 20 Nov would contradict the demo case's own date
          if (/^Date:/.test(head)) return null;
          return (
            <p key={i}>
              {p.map((line, j) => {
                const subject = /^Subject:/.test(line);
                return (
                  <span key={j}>
                    {j > 0 && <br />}
                    {subject ? (
                      <>
                        <b>Subject:</b>
                        {line.slice("Subject:".length)}
                      </>
                    ) : (
                      line
                    )}
                  </span>
                );
              })}
            </p>
          );
        })}
    </div>
  );
}

/**
 * The landing: the headline and what HourSeal does, the one action and the demo, then the hero object (the demo case's
 * receipt and chat with the mismatch ringed), then what you leave with (the bank letter, already written and stamped).
 */
export default function Landing() {
  const receipt = landingReceipt();
  return (
    <>
      <SiteHeader bare />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <div className="hs-wrap">
          <div className="hs-grid landing-hero">
            <h1 className="display landing-title">
              <span>{k.titleLines[0]}</span> <span>{k.titleLines[1]}</span>
            </h1>
            <div className="landing-intro">
              <p className="landing-lede">{k.lead}</p>
              <div className="landing-cta">
                <ButtonLink href="/start">{k.cta}</ButtonLink>
                <TextLink href="/demo" standalone className="font-medium">
                  {k.demo}
                </TextLink>
              </div>
              <p className="landing-privacy">{k.privacy}</p>
            </div>
          </div>

          <CatchFigure receipt={receipt} />

          <section className="landing-leave" aria-labelledby="leave-title">
            <div className="landing-leave-text">
              <h2 id="leave-title">{k.leave.title}</h2>
              <p>{k.leave.letter}</p>
              <p>{k.leave.form}</p>
              <p>{k.leave.sealed}</p>
              <TextLink href="/demo" standalone className="mt-3 font-medium">
                {k.leave.walk}
              </TextLink>
            </div>
            <Paper className="landing-letter" role="group" aria-label={k.leave.letterLabel}>
              <LetterLines lines={landingLetter()} />
              <PaperFoot note={k.leave.letterNote} stampHash={SAMPLE_HASH} />
            </Paper>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
