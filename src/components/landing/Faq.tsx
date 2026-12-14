import { t } from "@/i18n";

const k = t.landing.faq;

/** Questions people ask in the first hour: seven native disclosure rows, the first open. */
export function Faq() {
  return (
    <section className="section band" id="faq" data-section="faq" aria-labelledby="h-faq">
      <div className="hs-wrap faq-grid">
        <div>
          <h2 className="h2" id="h-faq">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
        </div>
        <div className="faq">
          {k.items.map((item, i) => (
            <details key={item.q} open={i === 0}>
              <summary>
                {item.q}
                <span className="pm" aria-hidden="true" />
              </summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
