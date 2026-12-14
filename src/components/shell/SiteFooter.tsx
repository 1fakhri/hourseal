import { t } from "@/i18n";

/** The footer on every app page (the landing has its own LandingFooter): one line, "HourSeal gives guidance, not legal advice. It files nothing for you." */
export function SiteFooter() {
  return (
    <footer className="hs-wrap mt-auto pb-10 pt-14">
      <p className="text-small text-ink-2">{t.app.footer}</p>
    </footer>
  );
}
