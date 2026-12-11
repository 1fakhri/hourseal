import type { Metadata } from "next";
import { t } from "@/i18n";
import { Container } from "@/components/shell/Container";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { DemoChooser } from "./DemoChooser";

export const metadata: Metadata = { title: t.demo.title, description: t.demo.lead };

export default function DemoPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Container className="flex max-w-[960px] flex-col gap-8 pb-16 pt-8 md:pt-12">
          <div className="flex flex-col gap-2">
            <h1>{t.demo.title}</h1>
            <p className="max-w-[56ch] text-ink-secondary">{t.demo.lead}</p>
            <p className="max-w-[56ch] text-ink-secondary">{t.demo.outcome}</p>
          </div>
          <DemoChooser />
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
