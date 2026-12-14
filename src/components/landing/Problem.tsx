import { t } from "@/i18n";

const k = t.landing.problem;
// where each tick sits on the 12-hour line (0, 1, 3, 6, 9 and 12 hours)
const TICKS = [0, 1, 3, 6, 9, 12];

/**
 * Why the first hour: the sourced 80% (exactly as the source says it), a 12-hour line with the first hour marked and
 * the late reports hatched (an image with its words in its label), and the OJK quote in Indonesian with its English.
 */
export function Problem() {
  return (
    <section className="section band" data-section="problem" aria-labelledby="h-problem">
      <div className="hs-wrap problem-grid">
        <div>
          <p className="eyebrow">{k.eyebrow}</p>
          <p className="bigstat" id="h-problem">
            {k.stat}
          </p>
          <p className="bigstat-cap">
            {k.caption}
            <sup className="ref">{k.ref}</sup>
          </p>
        </div>
        <div>
          <div className="timeline" role="img" aria-label={k.timelineLabel}>
            <div className="tl-axis">
              <p className="tl-note tl-note-start">
                <b>{k.hour.title}</b>
                {k.hour.body}
              </p>
              <p className="tl-note tl-note-end">
                <b>{k.late.title}</b>
                {k.late.body}
              </p>
              <div className="tl-track" />
              <div className="tl-hour" />
              <div className="tl-late" />
              {k.ticks.map((tick, i) => (
                <span key={tick} className="tl-tick" style={{ left: `${(TICKS[i] / 12) * 100}%` }}>
                  {tick}
                </span>
              ))}
            </div>
          </div>
          <figure className="quote">
            <blockquote lang="id">{k.quote}</blockquote>
            <p className="tr">{k.quoteEn}</p>
            <cite className="small">{k.cite}</cite>
          </figure>
          <p className="fn">{k.footnote}</p>
        </div>
      </div>
    </section>
  );
}
