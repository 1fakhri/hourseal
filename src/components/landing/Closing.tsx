import { t } from "@/i18n";
import { ButtonLink, TextLink } from "@/ui/ButtonLink";

const k = t.landing;

/** The closing: if it just happened, start now. The petrol "I just got scammed" on white, and the sample case. */
export function Closing() {
  return (
    <section className="closing" data-section="closing" aria-labelledby="h-close">
      <div className="hs-wrap">
        <h2 className="display" id="h-close">
          {k.closing.title} <span className="soft">{k.closing.soft}</span>
        </h2>
        <div className="hero-cta">
          <ButtonLink href="/start" size="lg">
            {k.cta}
          </ButtonLink>
          <TextLink href="/demo" standalone>
            {k.sample}
          </TextLink>
        </div>
        <p className="small">{k.closing.small}</p>
      </div>
    </section>
  );
}
