// Display formats for the core-loop screens (the case's own time zone; amounts in the country's style).
import { formatMoney, parseTime, type CountryCode } from "@/lib/checks/crossChecks";

/** "20 Nov 2026, 9:41 PM" in the case's zone; the input as is when it is not a time. */
export function formatWhen(value: string, tz: string): string {
  const ms = parseTime(value, tz);
  if (ms === null) return value;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}

/** "9:52 PM" in the case's zone. */
export function formatClock(value: string, tz: string): string {
  const ms = parseTime(value, tz);
  if (ms === null) return value;
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ms));
}

export const formatAmount = (value: string, country: CountryCode) => formatMoney(value, country);

export const humanSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
