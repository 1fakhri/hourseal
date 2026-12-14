import { t } from "@/i18n";
import { InView } from "./InView";

const k = t.landing.how;
const SHOTS = ["phone-evidence", "phone-check-mismatch", "phone-report-in", "phone-sealed"];

/**
 * How it works: the section head, then the four steps as one strip joined to their phone screens (linear-detail-flow).
 * Each crop fills its column with no inner padding (critique R7: at least 340 px wide at 1440 and at 390), cut 480 px
 * tall; the strip bleeds past the text column on wide screens so it can.
 */
export function HowItWorks() {
  return (
    <section className="section" id="how" data-section="how" aria-labelledby="h-how">
      <div className="hs-wrap">
        <div className="sec-head">
          <h2 className="h2" id="h-how">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
          <p className="lead">{k.lead}</p>
        </div>
        <ol className="flow">
          {k.steps.map((step, i) => (
            <li key={step.name} className="flow-step">
              <div className="flow-head">
                <p className="flow-k">
                  <b>{step.name}</b>
                  <span>{step.time}</span>
                </p>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
              <InView className="flow-shot">
                {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
                <img src={`/landing/${SHOTS[i]}.png`} width={390} height={844} alt={step.alt} loading="lazy" decoding="async" />
              </InView>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
