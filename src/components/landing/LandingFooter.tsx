import Link from "next/link";
import { t } from "@/i18n";
import { LogoMark } from "@/components/shell/LogoMark";

const k = t.landing.footer;
const INDIA = ["tel:1930", "https://cybercrime.gov.in"];
const INDONESIA = ["https://iasc.ojk.go.id", "tel:157"];

/**
 * The landing's footer on the petrol field (landing.py `footer`), landing-only (Task 2 fix ruling: app pages keep
 * SiteFooter's plain legal line): the reverse mark and wordmark with what HourSeal is for, where
 * to report in India and Indonesia, HourSeal's own pages, and the legal lines (guidance, not legal advice; files
 * nothing; not affiliated; the sample cases are made up; the stat's source).
 */
export function LandingFooter() {
  return (
    <footer className="landing-footer">
      <div className="hs-wrap">
        <div className="foot-top">
          <div>
            <p className="foot-big">
              <LogoMark size={56} tone="reverse" />
              {t.app.name}
            </p>
            <p className="foot-tagline">{k.tagline}</p>
          </div>
          <div>
            <h2>{k.india}</h2>
            <ul>
              {k.indiaLinks.map((l, i) => (
                <li key={l.label}>
                  <a href={INDIA[i]}>{l.label}</a>
                  <span>{l.note}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>{k.indonesia}</h2>
            <ul>
              {k.indonesiaLinks.map((l, i) => (
                <li key={l.label}>
                  <a href={INDONESIA[i]}>{l.label}</a>
                  <span>{l.note}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>{k.site}</h2>
            <ul>
              <li>
                <Link href="/start">{k.start}</Link>
              </li>
              <li>
                <Link href="/demo">{t.landing.sample}</Link>
              </li>
              <li>
                <Link href="/#seal">{k.checkSeal}</Link>
              </li>
              <li>
                <Link href="/cases">{k.myCases}</Link>
              </li>
              <li>
                <Link href="/#privacy">{k.privacy}</Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="foot-legal">
          <div>
            {k.legal.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <div>
            <p>{k.url}</p>
            <p>{k.made}</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
