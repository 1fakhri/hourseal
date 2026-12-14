import type { Metadata } from "next";
import Link from "next/link";
import { t } from "@/i18n";
import { SkipLink } from "@/components/app/AppShell";
import { AppTopBar } from "@/components/app/AppTopBar";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { ButtonLink } from "@/ui/ButtonLink";
import { DemoChooser } from "./DemoChooser";

export const metadata: Metadata = { title: t.demo.title, description: t.demo.lead };

/**
 * The sample case chooser (build/mockups-v3 demo.html): the app's top bar with "My cases" and the screen's one primary,
 * "I just got scammed", then the title, what you get, and the two sample cases. No rail: it is not a case yet. Then the plain legal line
 * (SiteFooter), set on the column.
 */
export default function DemoPage() {
  return (
    <div className="app">
      <SkipLink />
      <AppTopBar
        right={
          <>
            <Link href="/cases" className="plain hide-m">
              {t.app.myCases}
            </Link>
            <ButtonLink href="/start" size="sm">
              {t.landing.cta}
            </ButtonLink>
          </>
        }
      />
      <main id="main" tabIndex={-1} className="demo-main">
        <h1 className="app-h1">{t.demo.title}</h1>
        <p className="app-lead">{t.demo.lead}</p>
        <p className="app-lead">{t.demo.outcome}</p>
        <DemoChooser />
      </main>
      <SiteFooter />
    </div>
  );
}
