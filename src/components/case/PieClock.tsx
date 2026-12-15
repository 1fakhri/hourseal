"use client";
import { t } from "@/i18n";
import { minutesLeftOf, piePath } from "@/lib/case/dial";
import type { LocalCase } from "@/lib/store/db";
import { cn } from "@/ui/cn";
import { useGoldenHour } from "./GoldenHourDial";

const k = t.shell;

/**
 * The top bar's clock (design-direction-v3 §7): a pie of the minutes left beside "46:12 left in the golden hour"
 * ("46:12 left" on a phone). After the hour the pie is empty and the words say since when ("1 h 5 m ago" on a phone). Ink only: no red phase
 * (ruling R3). The digits keep a fixed min-width, never tabular figures. Not a `timer` role: the case home's hero clock
 * is the page's timer.
 */
export function PieClock({ c }: { c: Pick<LocalCase, "scamAt" | "openedAt"> }) {
  const { now, g } = useGoldenHour(c);
  const first = g.phase === "first";
  const pie = piePath(!now ? 60 : first ? minutesLeftOf(g.left) : 0);
  const since = c.scamAt ? t.clock.sincePaid : t.clock.sinceOpened;
  const sinceShort = c.scamAt ? k.clockSinceShort.paid : k.clockSinceShort.opened;
  return (
    <div className="clock-mini" data-clock="mini" data-phase={g.phase}>
      <svg viewBox="-12 -12 24 24" aria-hidden="true" className="text-ink">
        <circle r="11" fill="none" stroke="currentColor" strokeWidth="1.5" />
        {pie && <path d={pie} fill="currentColor" />}
      </svg>
      <span>
        <b className={cn(!first && "since")}>{now ? g.text : "--:--"}</b>{" "}
        <span className="long">{first ? k.clockLeft : since}</span>
        <span className="short-m">{first ? k.clockLeftShort : sinceShort}</span>
      </span>
    </div>
  );
}
