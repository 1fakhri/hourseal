import { t } from "@/i18n";

const k = t.landing.who;

/** Who it's for: an index of three rows (India, Indonesia, helping a parent), not cards. */
export function Who() {
  return (
    <section className="section" data-section="who" aria-labelledby="h-who">
      <div className="hs-wrap">
        <h2 className="h2 who-title" id="h-who">
          {k.title} <span className="soft">{k.soft}</span>
        </h2>
        <div className="who">
          {k.rows.map((row) => (
            <div key={row.title} className="who-row">
              <h3>{row.title}</h3>
              <p>{row.body}</p>
              <p className="who-meta">
                <b>{row.metaTitle}</b>
                {row.meta}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
