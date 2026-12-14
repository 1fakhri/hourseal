import { t } from "@/i18n";
import { InView } from "./InView";

const k = t.landing.seal;

/**
 * Change one byte and the seal breaks: the verify page holding (a petrol dot: HourSeal's own UI has no green) and
 * broken (a red dot), then what the seal is and what it doesn't prove, as a spec sheet. Each spec row can carry one
 * link after its text: "Check the sample seal" goes on the first once the permanent sample pack exists (ruling R2).
 */
export function SealSection() {
  return (
    <section className="section band" id="seal" data-section="seal" aria-labelledby="h-seal">
      <div className="hs-wrap">
        <div className="sec-head sec-head-flush">
          <h2 className="h2" id="h-seal">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
          <p className="lead">{k.lead}</p>
        </div>
        <div className="seal-grid">
          <div className="seal-pane">
            <p className="cap">
              <span className="dot holds" />
              {k.holds}
            </p>
            <InView className="shot">
              {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
              <img src="/landing/verify-green.png" width={960} height={603} alt={k.holdsAlt} loading="lazy" decoding="async" />
            </InView>
          </div>
          <div className="seal-pane">
            <p className="cap">
              <span className="dot broken" />
              {k.broken}
            </p>
            <InView className="shot">
              {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
              <img src="/landing/verify-red.png" width={960} height={631} alt={k.brokenAlt} loading="lazy" decoding="async" />
            </InView>
          </div>
        </div>
        <dl className="specs">
          {k.specs.map((s) => (
            <div key={s.term}>
              <dt>{s.term}</dt>
              <dd>{s.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
