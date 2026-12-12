import { t } from "@/i18n";

/**
 * The demo line in the subbar on every screen of a demo case (LocalCase.isDemo): "Demo case." under 1080 px, "Demo
 * case. Nothing is filed." from 1080 (handoff "Step tabs and demo line"). A note, named for assistive tech.
 */
export function DemoRibbon() {
  return (
    <p role="note" aria-label={t.app.demoRibbon} className="subbar-demo">
      {t.app.demoShort}
      <span className="subbar-demo-long"> {t.app.demoLong}</span>
    </p>
  );
}
