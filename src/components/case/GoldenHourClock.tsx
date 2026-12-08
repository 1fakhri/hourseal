"use client";
import { useId } from "react";
import { Hourglass } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { formatCaseTime, goldenHour } from "@/lib/case/clock";
import type { LocalCase } from "@/lib/store/db";
import { cn } from "@/ui/cn";
import { ClockDigits } from "./ClockDigits";
import { useNow } from "./hooks";

const k = t.clock;

/**
 * The case's golden hour at the shared per-second tick. Everything that depends on the phase (the clock, the IASC
 * title) reads it from here, so they flip on the same second. `now` is 0 on the server and during hydration.
 */
export function useGoldenHour(c: Pick<LocalCase, "scamAt" | "openedAt">) {
  const now = useNow(1000);
  return { now, g: goldenHour(now ? now - Date.parse(c.scamAt ?? c.openedAt) : 0) };
}

/**
 * The golden-hour clock, one component and one wording for India and Indonesia. During the first hour after paying
 * it counts down ("41:12 left in the golden hour"); after it, it shows the time since paying ("1 h 23 m since you
 * paid") and what still works. `hero`: the case home's visual anchor. `compact`: the sticky header on the other steps.
 * The seconds tick (the only perpetual motion in the app): text only, no transition, so reduced motion changes
 * nothing. Digits are tabular so the layout never shifts.
 */
export function GoldenHourClock({ c, variant }: { c: LocalCase; variant: "hero" | "compact" }) {
  const { now, g } = useGoldenHour(c);
  const id = useId();
  const paid = Boolean(c.scamAt);
  const first = g.phase === "first";
  const label = first ? k.left : paid ? k.sincePaid : k.sinceOpened;

  if (variant === "compact") {
    return (
      <div className="flex flex-col items-end leading-none" data-clock="compact" data-phase={g.phase}>
        <span id={id} className="text-caption text-ink-secondary">
          {first ? k.name : paid ? k.headerSincePaid : k.headerSinceOpened}
        </span>
        <span className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
          <span role="timer" aria-live="off" aria-labelledby={id} className="mono text-[22px] font-semibold leading-7 tracking-[-0.01em] text-ink">
            {now ? <Reading text={g.text} small /> : "--:--"}
          </span>
          {first && (
            <span aria-hidden="true" className="text-caption font-medium text-ink-secondary">
              {k.leftShort}
            </span>
          )}
          <span className="sr-only">{now ? g.spoken : ""}</span>
        </span>
      </div>
    );
  }

  return (
    <section aria-labelledby={`${id}-t`} data-clock="hero" data-phase={g.phase} className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5 md:gap-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`${id}-t`} className="flex items-center gap-2 self-center text-small font-medium text-accent-ink">
          <Hourglass size={20} aria-hidden="true" className="shrink-0" />
          {k.name}
        </h2>
        <p className="text-small text-ink-secondary">{paid ? fmt(k.paidAt, { time: formatCaseTime(c.scamAt!, c.tz, true) }) : k.unsure}</p>
      </div>
      <p className="flex max-w-none flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          role="timer"
          aria-live="off"
          aria-labelledby={`${id}-l`}
          className={cn(
            "mono font-semibold leading-none tracking-[-0.04em] text-ink",
            first ? "text-[56px] md:text-[80px]" : "text-[44px] md:text-[64px]",
          )}
        >
          {now ? <Reading text={g.text} /> : "--:--"}
        </span>
        <span id={`${id}-l`} className="text-[20px] font-medium leading-7 text-ink-secondary md:text-[24px] md:leading-8">
          {label}
        </span>
        <span className="sr-only">{now ? g.spoken : ""}</span>
      </p>
      {first && (
        <span aria-hidden="true" className="relative block h-2 overflow-hidden rounded-full bg-subtle">
          <span className="absolute inset-0 origin-left rounded-full bg-accent" style={{ transform: `scaleX(${now ? g.fraction : 1})` }} />
        </span>
      )}
      <p className="font-medium text-ink">{first ? k.first[c.country] : k.after[c.country]}</p>
    </section>
  );
}

/** "41:12" with the colon pulled in (ClockDigits); "1 h 23 m" with the digits in mono and the units smaller, in sans, so the gaps read naturally. */
function Reading({ text, small = false }: { text: string; small?: boolean }) {
  if (!text.includes(" ")) return <ClockDigits text={text} />;
  return (
    <>
      {text.split(" ").map((part, i, all) =>
        /^\d/.test(part) ? (
          <span key={i}>{part}</span>
        ) : (
          // the spaces live in the small sans span, so they are narrow but the text still reads "1 h 23 m"
          <span key={i} className={cn("whitespace-pre font-sans font-semibold", small ? "text-caption" : "text-[0.5em]", "tracking-normal text-ink-secondary", i < all.length - 1 && "mr-[0.4em]")}>
            {` ${part}${i < all.length - 1 ? " " : ""}`}
          </span>
        ),
      )}
    </>
  );
}
