import { t } from "@/i18n";
import { PenRing } from "@/components/artefacts/PenRing";
import { Icon } from "@/ui/Icon";

const k = t.landing.never;

/**
 * HourSeal will never ask for money or an OTP, on the night band: what it never asks for, the official channels, and a
 * recovery-scam message on a phone (an artefact, labelled as an example) with the fee and the OTP ringed in pen.
 */
export function Never() {
  const [before, fee, mid, otp, after] = k.phone.second;
  return (
    <section className="section night" data-section="never" aria-labelledby="h-never">
      <div className="hs-wrap never-grid">
        <div>
          <h2 className="h2" id="h-never">
            {k.title} <span className="soft">{k.soft}</span>
          </h2>
          <p className="body-l never-body">{k.body}</p>
          <ul className="never-list">
            {k.list.map((item) => (
              <li key={item}>
                <Icon name="no" />
                {item}
              </li>
            ))}
          </ul>
          <div className="official">
            <h3>{k.officialTitle}</h3>
            <ul>
              {k.official.map((o) => (
                <li key={o.name}>
                  {o.name} <span>{o.where}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <figure className="phone-scene">
          <figcaption className="example-tag">{k.exampleTag}</figcaption>
          <div className="phone" data-artefact="">
            <div className="phone-in">
              <div className="phone-top">
                <span className="avatar" aria-hidden="true">
                  {k.phone.avatar}
                </span>
                <div>
                  <b>{k.phone.name}</b>
                  <span>{k.phone.status}</span>
                </div>
              </div>
              <div className="phone-chat">
                <p className="bub">
                  {k.phone.first}
                  <time>{k.phone.firstAt}</time>
                </p>
                <p className="bub">
                  {before}
                  <PenRing>{fee}</PenRing>
                  {mid}
                  <PenRing>{otp}</PenRing>
                  {after}
                  <time>{k.phone.secondAt}</time>
                </p>
                <p className="pen-note">{k.note}</p>
              </div>
            </div>
          </div>
        </figure>
      </div>
    </section>
  );
}
