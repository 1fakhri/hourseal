import { Flask } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { Container } from "./Container";

/** Persistent amber-wash ribbon on every screen of a demo case (LocalCase.isDemo). */
export function DemoRibbon() {
  return (
    <div role="note" aria-label={t.app.demoRibbon} className="border-t border-accent/50 bg-accent-wash">
      <Container className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-0.5 py-2 text-small">
        <Flask size={20} aria-hidden="true" className="shrink-0 text-accent-ink" />
        <span className="font-semibold text-accent-ink">{t.app.demoRibbon}</span>
        <span className="text-ink-secondary">{t.app.demoRibbonNote}</span>
      </Container>
    </div>
  );
}
