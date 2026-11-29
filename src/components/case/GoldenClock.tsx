"use client";
import { useId } from "react";
import { t } from "@/i18n";
import { formatElapsed } from "@/lib/case/clock";
import { useNow } from "./hooks";

/**
 * The golden-hour clock: time since the payment (or since the case was opened). The seconds tick; that is
 * the only perpetual motion in the app. Text only, no pulse. role="timer" is not announced as it changes.
 */
export function GoldenClock({ since, paid }: { since: string; paid: boolean }) {
  const now = useNow(1000);
  const id = useId();
  const e = formatElapsed(now ? now - Date.parse(since) : 0);
  const label = paid ? t.clock.sincePaid : t.clock.sinceOpened;
  return (
    <div className="flex flex-col items-end leading-none">
      <span id={id} className="text-caption text-ink-secondary">
        {label}
      </span>
      <span className="mt-1 flex items-baseline gap-1">
        <span
          role="timer"
          aria-live="off"
          aria-labelledby={id}
          className="mono text-[22px] font-semibold leading-7 tracking-[-0.01em] text-ink"
        >
          {now ? e.text : "--:--"}
        </span>
        <span aria-hidden="true" className="text-caption font-medium text-ink-secondary">
          {e.unit === "min" ? t.clock.unitMin : t.clock.unitH}
        </span>
        <span className="sr-only">{now ? e.spoken : ""}</span>
      </span>
    </div>
  );
}
