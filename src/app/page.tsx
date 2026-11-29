import Link from "next/link";
import { ArrowRight, DeviceMobile, EyeSlash, HandPalm } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { ReviewStill } from "@/components/landing/ReviewStill";
import { Container } from "@/components/shell/Container";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { ButtonLink } from "@/ui/ButtonLink";

const trust = [
  { Icon: EyeSlash, text: t.landing.trust.ai },
  { Icon: DeviceMobile, text: t.landing.trust.files },
  { Icon: HandPalm, text: t.landing.trust.filed },
];

export default function Landing() {
  return (
    <>
      <div className="gh-horizon">
        <SiteHeader transparent />
        <main id="main" tabIndex={-1} className="outline-none">
          <section aria-labelledby="hero-title">
            <Container className="grid items-center gap-12 pb-16 pt-8 md:pt-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16 lg:pb-24 lg:pt-20">
              <div className="flex flex-col items-center gap-6 text-center lg:items-start lg:text-left">
                <p className="text-small font-medium text-accent-ink">{t.landing.eyebrow}</p>
                <h1 id="hero-title" className="text-display max-w-[16ch] text-balance font-semibold tracking-[-0.02em]">
                  {t.landing.title}
                </h1>
                <p className="max-w-[52ch] text-ink-secondary md:text-[19px] md:leading-[30px]">{t.landing.lead}</p>
                <div className="flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row sm:gap-6">
                  <ButtonLink href="/start" size="lg" className="w-full sm:w-auto">
                    {t.landing.cta}
                    <ArrowRight size={20} aria-hidden="true" />
                  </ButtonLink>
                  <Link
                    href="/demo"
                    prefetch={false}
                    className="inline-flex min-h-12 items-center rounded-control px-2 font-medium text-accent-ink underline decoration-accent-ink/40 underline-offset-4 hover:decoration-accent-ink"
                  >
                    {t.landing.demo}
                  </Link>
                </div>
                <ul
                  aria-label={t.landing.trustLabel}
                  className="mt-2 flex w-full flex-col items-center gap-3 border-t border-line pt-6 lg:items-start"
                >
                  {trust.map(({ Icon, text }) => (
                    <li key={text} className="flex items-center gap-2.5 text-small text-ink-secondary">
                      <Icon size={20} aria-hidden="true" className="shrink-0 text-accent-ink" />
                      {text}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="hidden lg:block">
                <ReviewStill />
              </div>
            </Container>
          </section>
          <div className="border-t border-line">
            <HowItWorks />
          </div>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
