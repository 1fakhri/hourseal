import type { Metadata } from "next";
import { DeviceMobile, EyeSlash, HandPalm } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { Container } from "@/components/shell/Container";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { StartForm } from "./StartForm";

export const metadata: Metadata = { title: t.start.title, description: t.start.lead };

const trust = [
  { Icon: EyeSlash, text: t.landing.trust.ai },
  { Icon: DeviceMobile, text: t.landing.trust.files },
  { Icon: HandPalm, text: t.landing.trust.filed },
];

export default function StartPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Container className="grid gap-12 pb-16 pt-8 md:pt-12 lg:grid-cols-[minmax(0,640px)_minmax(0,1fr)] lg:gap-16 xl:gap-24">
          <div className="mx-auto flex w-full max-w-[640px] flex-col gap-8 lg:mx-0">
            <div className="flex flex-col gap-2">
              <h1>{t.start.title}</h1>
              <p className="text-ink-secondary">{t.start.lead}</p>
            </div>
            <StartForm />
          </div>

          {/* desktop only: what happens after this screen, and the three promises */}
          <aside aria-labelledby="after-title" className="hidden lg:block">
            <div className="sticky top-8 flex flex-col gap-6 rounded-panel border border-line bg-surface p-6">
              <h2 id="after-title" className="text-[17px] leading-[26px]">
                {t.start.after}
              </h2>
              <ol className="flex flex-col gap-4">
                {t.landing.steps.map((step, i) => (
                  <li key={step.title} className="grid grid-cols-[32px_1fr] gap-3">
                    <span
                      aria-hidden="true"
                      className="tabular-nums grid size-8 place-items-center rounded-full border border-line-strong text-caption font-semibold text-ink"
                    >
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="flex flex-col gap-0.5 pt-1">
                      <span className="text-small font-semibold text-ink">{step.title}</span>
                      <span className="text-small text-ink-secondary">{step.body}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <ul aria-label={t.landing.trustLabel} className="flex flex-col gap-2.5 border-t border-line pt-5">
                {trust.map(({ Icon, text }) => (
                  <li key={text} className="flex items-center gap-2.5 text-small text-ink-secondary">
                    <Icon size={20} aria-hidden="true" className="shrink-0 text-accent-ink" />
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
