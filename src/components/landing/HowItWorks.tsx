import { fmt, t } from "@/i18n";
import { Container } from "@/components/shell/Container";

/** Three steps as a numbered timeline with a connecting line (horizontal on desktop, vertical on phones). */
export function HowItWorks() {
  const steps = t.landing.steps;
  return (
    <section aria-labelledby="how-title" className="py-16 md:py-24">
      <Container className="grid gap-10 lg:grid-cols-[260px_1fr] lg:gap-16">
        <div className="flex flex-col gap-2">
          <h2 id="how-title">{t.landing.howTitle}</h2>
          <p className="text-ink-secondary">{t.landing.howLead}</p>
        </div>
        <ol className="grid gap-8 md:grid-cols-3">
          {steps.map((step, i) => (
            <li key={step.title} className="relative grid content-start grid-cols-[40px_1fr] gap-4 md:grid-cols-1 md:gap-5">
              {/* the connecting line to the next step: down on phones, across from md */}
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-8 left-5 top-10 w-px bg-line-strong/60 md:-right-8 md:bottom-auto md:left-10 md:top-5 md:h-px md:w-auto"
                />
              )}
              <span
                aria-hidden="true"
                className="tabular-nums relative grid size-10 place-items-center rounded-full border border-line-strong bg-paper text-small font-semibold text-ink"
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="flex flex-col gap-1.5 pt-1.5 md:pt-0">
                <h3 className="text-[17px] font-semibold leading-[26px] text-ink">
                  <span className="sr-only">{fmt(t.landing.stepLabel, { n: i + 1 })}</span>
                  {step.title}
                </h3>
                <p className="text-small text-ink-secondary">{step.body}</p>
                <p className="mt-1 text-caption font-medium text-ink-secondary">{t.landing.stepTime[i]}</p>
              </div>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
