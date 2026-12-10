import Link from "next/link";
import { ArrowRight, DeviceMobile, EyeSlash, HandPalm, Hourglass } from "@phosphor-icons/react/dist/ssr";
import { t } from "@/i18n";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { ReviewStill } from "@/components/landing/ReviewStill";
import { ClockDigits } from "@/components/case/ClockDigits";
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
                {/* phones: the clock concept in the hero, compact, so the call to action stays above the fold */}
                <HeroClock compact />
                <p className="max-w-[52ch] text-ink-secondary md:text-[19px] md:leading-[30px]">{t.landing.lead}</p>
                {/* why now: research/04-problem-space.md ("Scams, Indonesia": 80% report after 12 hours, money moves
                    within about 1 hour; Kontan / Antara) */}
                <p data-testid="why-now" className="flex max-w-[52ch] items-start gap-2.5 text-left text-small text-ink">
                  <Hourglass size={20} aria-hidden="true" className="mt-0.5 text-accent-ink" />
                  <span>
                    <span className="font-medium">{t.landing.whyNow}</span>{" "}
                    <span className="text-ink-secondary">({t.landing.whyNowSource})</span>
                  </span>
                </p>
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
                    // the icon sits in the line, before the first word: centred with the text as one unit when it wraps (a
                    // flex row put it at the left edge of a centred two-line text, U6 item 11)
                    <li key={text} data-trust className="max-w-full text-balance text-center text-small text-ink-secondary lg:text-left">
                      <Icon size={20} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-5px] text-accent-ink" />
                      {text}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="hidden lg:flex lg:flex-col lg:gap-5">
                <HeroClock />
                <ReviewStill />
              </div>
            </Container>
          </section>
          <div className="border-t border-line">
            <HowItWorks />
          </div>
          <section aria-labelledby="close-title" className="border-t border-line">
            <Container className="flex flex-col items-center gap-5 py-16 text-center md:py-20 lg:flex-row lg:justify-between lg:text-left">
              <div className="flex max-w-[60ch] flex-col gap-2">
                <h2 id="close-title">{t.landing.close.title}</h2>
                <p className="text-ink-secondary">{t.landing.close.body}</p>
              </div>
              <ButtonLink href="/start" size="lg" className="w-full shrink-0 sm:w-auto">
                {t.landing.cta}
                <ArrowRight size={20} aria-hidden="true" />
              </ButtonLink>
            </Container>
          </section>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}

/**
 * The golden-hour clock as a still (the case home's hero): the idea of the product in one glance. `compact`: the
 * phone version inside the hero text (one row and the bar), hidden from lg up where the full one sits beside it.
 */
function HeroClock({ compact = false }: { compact?: boolean }) {
  const c = t.landing.clock;
  const bar = (
    <span className={compact ? "relative block h-1.5 overflow-hidden rounded-full bg-subtle" : "relative block h-2 overflow-hidden rounded-full bg-subtle"}>
      <span className="absolute inset-0 origin-left rounded-full bg-accent" style={{ transform: "scaleX(0.69)" }} />
    </span>
  );
  if (compact)
    return (
      <div
        aria-hidden="true"
        data-testid="hero-clock-compact"
        className="flex w-full max-w-[360px] select-none flex-col gap-2 rounded-panel border border-line bg-surface px-4 py-3 text-left shadow-[var(--shadow-overlay)] lg:hidden"
      >
        <span className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-small font-medium text-accent-ink">
            <Hourglass size={20} />
            {c.name}
          </span>
          <span className="flex items-baseline gap-1.5">
            <span className="mono text-[32px] font-semibold leading-none tracking-[-0.04em] text-ink">
              <ClockDigits text={c.reading} />
            </span>
            <span className="text-small font-medium text-ink-secondary">{c.left}</span>
          </span>
        </span>
        {bar}
        <span className="text-small font-medium text-ink">{c.line}</span>
      </div>
    );
  return (
    <div aria-hidden="true" className="mx-auto flex w-full max-w-[460px] select-none flex-col gap-2 rounded-panel border border-line bg-surface p-5 shadow-[var(--shadow-overlay)]">
      <span className="flex items-center gap-2 text-small font-medium text-accent-ink">
        <Hourglass size={20} />
        {c.name}
      </span>
      <span className="flex items-baseline gap-2">
        <span className="mono text-[48px] font-semibold leading-none tracking-[-0.04em] text-ink">
          <ClockDigits text={c.reading} />
        </span>
        <span className="text-[20px] font-medium text-ink-secondary">{c.left}</span>
      </span>
      {bar}
      <span className="text-small font-medium text-ink">{c.line}</span>
    </div>
  );
}
