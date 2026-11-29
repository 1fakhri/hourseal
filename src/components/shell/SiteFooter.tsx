import { t } from "@/i18n";
import { Container } from "./Container";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-line">
      <Container className="py-6">
        <p className="text-small text-ink-secondary">{t.app.footer}</p>
      </Container>
    </footer>
  );
}
