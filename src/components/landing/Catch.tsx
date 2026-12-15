import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { InView } from "./InView";

const k = t.landing.catch;

/** The catch, on the night band: one rupee apart, what HourSeal checks, and the check screen's crop running off the edge. */
export function Catch() {
  return (
    <section className="section night" data-section="catch" aria-labelledby="h-catch">
      <div className="hs-wrap catch-grid">
        <div>
          <p className="eyebrow">{k.eyebrow}</p>
          <h2 className="h2" id="h-catch">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
          <p className="body-l catch-body">{k.body}</p>
          <ul className="catch-list">
            {k.items.map((item, i) => (
              <li key={item.title} className={cn(i === 0 && "on")}>
                <p className="t">{item.title}</p>
                {"body" in item && <p>{item.body}</p>}
              </li>
            ))}
          </ul>
        </div>
        <div className="catch-shot">
          <InView className="shot">
            {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 2x product crop */}
            <img src="/landing/catch-check.png" width={1168} height={668} alt={k.shotAlt} loading="lazy" decoding="async" />
          </InView>
        </div>
      </div>
    </section>
  );
}
