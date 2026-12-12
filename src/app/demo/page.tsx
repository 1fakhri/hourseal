import type { Metadata } from "next";
import { t } from "@/i18n";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { DemoChooser } from "./DemoChooser";

export const metadata: Metadata = { title: t.demo.title, description: t.demo.lead };

export default function DemoPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <div className="hs-wrap pb-6 pt-8 lg:pt-12">
          <div className="max-w-[860px]">
            <h1>{t.demo.title}</h1>
            <p className="lead text-ink-2">{t.demo.lead}</p>
            <p className="lead text-ink-2">{t.demo.outcome}</p>
            <div className="mt-8">
              <DemoChooser />
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
