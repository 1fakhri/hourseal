"use client";
import { useId } from "react";
import { fmt, t } from "@/i18n";
import { formatCaseTime, goldenHour } from "@/lib/case/clock";
import type { LocalCase } from "@/lib/store/db";
import { cn } from "@/ui/cn";
import { ClockBand } from "./ClockBand";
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
 * it counts down; after it, it shows the time since paying and what still works. It counts from the receipt's payment
 * time, a real deadline, never theatre.
 * - `compact`: the case header (handoff "Header with the clock band"). Two grid cells: the band (a gauge with
 *   60/45/30/15/0 ticks; a thin bar under 1080 px) and the numerals at h2 size with "left" (under 1080) or "left in the
 *   first hour after the 10:04 PM payment". Quiet: it never competes with the page heading.
 * - `hero`: the case home's anchor, information on the ground (no box).
 * In the last 15 minutes the numerals and the band turn red. The seconds tick (the only perpetual motion in the app):
 * text only, so reduced motion changes nothing. Digits are tabular so the layout never shifts.
 */
export function GoldenHourClock({ c, variant }: { c: LocalCase; variant: "hero" | "compact" }) {
  const { now, g } = useGoldenHour(c);
  const id = useId();
  const paid = Boolean(c.scamAt);
  const first = g.phase === "first";
  const late = first && now > 0 && g.fraction <= 0.25;
  const label = first ? k.left : paid ? k.sincePaid : k.sinceOpened;

  if (variant === "compact") {
    const long = first
      ? paid
        ? fmt(k.headerLong, { time: formatCaseTime(c.scamAt!, c.tz) })
        : k.headerLongOpened
      : paid
        ? k.sincePaid
        : k.sinceOpened;
    return (
      <>
        {first ? <ClockBand fraction={now ? g.fraction : 1} /> : <span aria-hidden="true" />}
        <p className="hclock" data-clock="compact" data-phase={g.phase} data-late={late || undefined}>
          {/* named in full ("47 minutes 13 seconds left in the golden hour"): the visible words beside it are short */}
          <b role="timer" aria-live="off" aria-label={now ? g.spoken : k.name}>
            {now ? <Reading text={g.text} /> : "--:--"}
          </b>
          <span aria-hidden="true" className="hclock-short">
            {first ? k.leftShort : paid ? k.sincePaid : k.sinceOpened}
          </span>
          <span aria-hidden="true" className="hclock-long">
            {long}
          </span>
        </p>
      </>
    );
  }

  return (
    <section aria-labelledby={`${id}-t`} data-clock="hero" data-phase={g.phase} data-late={late || undefined} className="flex flex-col">
      <h2 id={`${id}-t`} className="sr-only">
        {k.name}
      </h2>
      <p className="flex max-w-none flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          role="timer"
          aria-live="off"
          aria-label={now ? g.spoken : k.name}
          className={cn("hclock-num leading-none", first ? "text-[64px] lg:text-[88px]" : "text-[48px] lg:text-[64px]", late && "text-red")}
        >
          {now ? <Reading text={g.text} /> : "--:--"}
        </span>
        <span aria-hidden="true" className="text-[19px] font-medium leading-7 text-ink-2 lg:text-[22px] lg:leading-8">
          {label}
        </span>
      </p>
      {first && <ClockBand fraction={now ? g.fraction : 1} className="mt-4 h-[30px]! max-w-[640px]" />}
      <p className="mt-3 text-small text-ink-2">{paid ? fmt(k.paidAt, { time: formatCaseTime(c.scamAt!, c.tz, true) }) : k.unsure}</p>
      <p className="mt-1 font-medium text-ink">{first ? k.first[c.country] : k.after[c.country]}</p>
    </section>
  );
}

/** "41:12" with the colon pulled in (ClockDigits); "1 h 23 m" with the units smaller, in the sans, so the gaps read naturally. */
function Reading({ text }: { text: string }) {
  if (!text.includes(" ")) return <ClockDigits text={text} />;
  return (
    <>
      {text.split(" ").map((part, i, all) =>
        /^\d/.test(part) ? (
          <span key={i}>{part}</span>
        ) : (
          // the spaces live in the small sans span, so they are narrow but the text still reads "1 h 23 m"
          <span key={i} className={cn("hclock-unit whitespace-pre", i < all.length - 1 && "mr-[0.3em]")}>
            {` ${part}${i < all.length - 1 ? " " : ""}`}
          </span>
        ),
      )}
    </>
  );
}
