import { t } from "@/i18n";
import { ButtonLink, TextLink } from "@/ui/ButtonLink";

const k = t.landing;

/**
 * The hero on the petrol field: the two-voice display headline, what HourSeal makes, the white "I just got scammed" and
 * the sample case, then the case home crossing out of the field (its phone crop at 720 px and under). The disclaimer
 * bar sits right under it.
 */
export function Hero() {
  return (
    <>
      <section className="hero" data-section="hero" aria-labelledby="h-hero">
        <div className="hs-wrap">
          <div className="hero-text">
            <h1 id="h-hero" className="display">
              <span className="soft">{k.hero.soft}</span> <br />
              {k.hero.title}
            </h1>
            <div className="hero-side">
              <p className="lead">{k.hero.lead}</p>
              <div className="hero-cta">
                <ButtonLink href="/start" size="lg">
                  {k.cta}
                </ButtonLink>
                <TextLink href="/demo" standalone>
                  {k.sample}
                </TextLink>
              </div>
            </div>
          </div>
          <div className="hero-shot">
            <div className="shot">
              <picture>
                <source media="(max-width: 720px)" srcSet="/landing/phone-case-home.png" width={390} height={844} />
                <img src="/landing/hero-case-home.png" width={1440} height={880} alt={k.hero.shotAlt} fetchPriority="high" />
              </picture>
            </div>
          </div>
        </div>
      </section>
      <div className="disclaimer">
        <div className="hs-wrap">
          <p>
            <strong>{k.disclaimer.strong}</strong> {k.disclaimer.rest}
          </p>
          <p className="small">{k.disclaimer.small}</p>
        </div>
      </div>
    </>
  );
}
