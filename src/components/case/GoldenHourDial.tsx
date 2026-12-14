"use client";
import { fmt, t } from "@/i18n";
import { formatCaseTime, goldenHour } from "@/lib/case/clock";
import { dialTicks, minutesLeftOf } from "@/lib/case/dial";
import type { LocalCase } from "@/lib/store/db";
import { cn } from "@/ui/cn";
import { useNow } from "./hooks";

const k = t.clock;
const HOUR = 3_600_000;
/** the spent marks' pale grey and the marks still to come in ink (parts.py dial_svg) */
const PALE = "#d3d6dd";
const INK = "#0b0c0f";

/**
 * The case's golden hour at the shared per-second tick. Everything that depends on the phase (the dial, the top bar's
 * pie, the IASC title) reads it from here, so they flip on the same second. `now` is 0 on the server and during
 * hydration.
 */
export function useGoldenHour(c: Pick<LocalCase, "scamAt" | "openedAt">) {
  const now = useNow(1000);
  return { now, g: goldenHour(now ? now - Date.parse(c.scamAt ?? c.openedAt) : 0) };
}

/**
 * The case home's golden-hour dial (design-direction-v3 §7, case-home.html `.dial-wrap`): 60 minute marks, one turning
 * pale each minute, no sweeping hand; the time left and its words in the centre; beside it when the hour ends and why it
 * matters. Counted from the payment (the receipt's time, or the one the user gave), a real deadline. Ink only (ruling
 * R3): after the hour every mark is pale and the centre says how long since the payment. The numerals change without
 * animation and keep a fixed min-width (never tabular figures). The marks are decoration; the timer says it in words.
 */
export function GoldenHourDial({ c }: { c: LocalCase }) {
  const { now, g } = useGoldenHour(c);
  const first = g.phase === "first";
  const paid = Boolean(c.scamAt);
  const left = !now ? 60 : first ? minutesLeftOf(g.left) : 0;
  const since = paid ? k.sincePaid : k.sinceOpened;
  const from = c.scamAt ?? c.openedAt;
  // India before the call: why the call comes first (the call block below holds it); else the country's line
  const why = first ? (c.country === "in" && !c.calledAt ? t.caseHome.call1930.body : k.first[c.country]) : k.after[c.country];

  return (
    <section aria-label={k.name} data-clock="hero" data-phase={g.phase} className="dial-wrap">
      <div className="dial">
        <svg viewBox="-100 -100 200 200" aria-hidden="true">
          {dialTicks(left, true).map((m, i) => (
            <line key={i} x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} stroke={m.spent ? PALE : INK} strokeWidth={m.width} strokeLinecap="round" />
          ))}
        </svg>
        <div className="dial-c">
          <b role="timer" aria-live="off" aria-label={!now ? k.name : first ? g.spoken : `${g.spoken} ${since}`} className={cn(!first && "since")}>
            {now ? <Reading text={g.text} /> : "--:--"}
          </b>
          <span aria-hidden="true">{first ? k.left : since}</span>
        </div>
      </div>
      <div>
        <p className="body-l text-ink">
          {!paid
            ? k.unsure
            : first
              ? // within the hour: the clock times alone ("You paid at 10:04 PM. The first hour ends at 11:04 PM.")
                fmt(k.paidEnds, { time: formatCaseTime(from, c.tz), end: formatCaseTime(new Date(Date.parse(from) + HOUR).toISOString(), c.tz) })
              : fmt(k.paidAt, { time: formatCaseTime(from, c.tz, true) })}
        </p>
        <p className="body-l mt-2.5">{why}</p>
      </div>
    </section>
  );
}

/** "46:12" as it is; "1 h 23 m" with the units smaller, so the gaps read naturally inside the dial. */
function Reading({ text }: { text: string }) {
  if (!text.includes(" ")) return <>{text}</>;
  return (
    <>
      {text.split(" ").map((part, i, all) =>
        /^\d/.test(part) ? (
          <span key={i}>{part}</span>
        ) : (
          // the spaces live in the small span, so they are narrow but the text still reads "1 h 23 m"
          <span key={i} className="dial-unit">
            {` ${part}${i < all.length - 1 ? " " : ""}`}
          </span>
        ),
      )}
    </>
  );
}
