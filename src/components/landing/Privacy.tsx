import { t } from "@/i18n";
import { InView } from "./InView";

const k = t.landing.privacy;

/** Your chat stays yours: the "What the AI sees" crop beside the four promises and the plain note on Gemini's free plan. */
export function Privacy() {
  return (
    <section className="section" id="privacy" data-section="privacy" aria-labelledby="h-privacy">
      <div className="hs-wrap privacy-grid">
        <InView className="shot">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
          <img src="/landing/ai-sees.png" width={768} height={780} alt={k.shotAlt} loading="lazy" decoding="async" />
        </InView>
        <div>
          <h2 className="h2" id="h-privacy">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
          <ul className="promises">
            {k.promises.map((p) => (
              <li key={p.title}>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </li>
            ))}
          </ul>
          <p className="fn">{k.note}</p>
        </div>
      </div>
    </section>
  );
}
