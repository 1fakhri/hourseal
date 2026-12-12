import type { Metadata } from "next";
import { t } from "@/i18n";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { StartForm } from "./StartForm";

export const metadata: Metadata = { title: t.start.title, description: t.start.lead };

/** Open a case: three questions on the left; from 1080 px what happens after this screen, as plain text, on the right. */
export default function StartPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <div className="hs-wrap hs-grid pb-6 pt-8 lg:pt-12">
          <div className="col-span-full max-w-[640px] lg:col-span-7">
            <h1>{t.start.title}</h1>
            <p className="lead text-ink-2">{t.start.lead}</p>
            <div className="mt-8">
              <StartForm />
            </div>
          </div>

          {/* from 1080 px: what happens after this screen */}
          <aside aria-labelledby="after-title" className="hidden lg:col-span-4 lg:col-start-9 lg:block lg:pt-[110px]">
            <h2 id="after-title">{t.start.after}</h2>
            <ol className="mt-4 flex flex-col">
              {t.landing.steps.map((step, i) => (
                <li key={step.title} className="border-t border-line py-4 first:border-t-0 first:pt-1">
                  <h3 className="flex gap-2">
                    <span className="tabular-nums text-ink-2">{i + 1}.</span>
                    {step.title}
                  </h3>
                  <p className="mt-1 text-small text-ink-2">{step.body}</p>
                </li>
              ))}
            </ol>
          </aside>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
