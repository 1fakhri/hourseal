import { fmt, t } from "@/i18n";
import { wallToUtc, zoneOffsetMs } from "@/lib/checks/crossChecks";
import { formatClock, formatDayTime } from "./format";

const pad = (n: number) => String(n).padStart(2, "0");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The golden-hour clock: mm:ss under an hour, then h:mm (hours keep counting past 24). */
export function formatElapsed(ms: number): { text: string; unit: "min" | "h"; spoken: string } {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 3600) {
    const m = Math.floor(s / 60);
    return { text: `${pad(m)}:${pad(s % 60)}`, unit: "min", spoken: `${plural(m, "minute")} ${plural(s % 60, "second")}` };
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return { text: `${h}:${pad(m)}`, unit: "h", spoken: `${plural(h, "hour")} ${plural(m, "minute")}` };
}

/** "HH:MM" (24-hour) for the wall clock in `tz` at `now`. */
export function wallTimeNow(tz: string, now: Date = new Date()): string {
  const wall = new Date(now.getTime() + zoneOffsetMs(now.getTime(), tz));
  return `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
}

/** How far ahead of now an entered time may be and still mean "today" (people round up: "about 9:45"). */
const ROUND_UP_MS = 2 * 3600_000;

/**
 * Resolves an "HH:MM" wall time in `tz` to the payment instant and the day it falls on. A time up to 2 h
 * ahead of now is today, clamped to now (a payment can't be in the future); further ahead means yesterday.
 * null when the input isn't a time.
 */
export function resolveScamTime(
  hhmm: string,
  tz: string,
  now: Date = new Date(),
): { iso: string; day: "today" | "yesterday"; label: string } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const [h, mi] = [Number(m[1]), Number(m[2])];
  if (h > 23 || mi > 59) return null;
  const wall = new Date(now.getTime() + zoneOffsetMs(now.getTime(), tz));
  const [y, mo, d] = [wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate()];
  const today = wallToUtc(y, mo, d, h, mi, 0, tz);
  let at: number;
  let day: "today" | "yesterday";
  if (today - now.getTime() > ROUND_UP_MS) {
    const prev = new Date(Date.UTC(y, mo - 1, d - 1));
    at = wallToUtc(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), h, mi, 0, tz);
    day = "yesterday";
  } else {
    at = Math.min(today, now.getTime());
    day = "today";
  }
  const iso = new Date(at).toISOString();
  return { iso, day, label: fmt(day === "today" ? t.start.when.today : t.start.when.yesterday, { time: formatCaseTime(iso, tz) }) };
}

export type PaidDay = "today" | "yesterday" | "earlier";
export type PaidInput = { day: PaidDay; time: string; date?: string };

/**
 * The payment instant from the start page's "When did you pay?": earlier today, yesterday, or a date ("YYYY-MM-DD")
 * and a time ("HH:MM"), in `tz`. A time up to 2 h ahead of now is clamped to now (people round up); later than that
 * is an error the user fixes, never silently another day.
 */
export function resolvePaidAt(input: PaidInput, tz: string, now: Date = new Date()): { iso: string; label: string } | { error: "time" | "date" | "future" } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(input.time.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { error: "time" };
  const [h, mi] = [Number(m[1]), Number(m[2])];
  const wall = new Date(now.getTime() + zoneOffsetMs(now.getTime(), tz));
  let [y, mo, d] = [wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate()];
  if (input.day === "yesterday") {
    const prev = new Date(Date.UTC(y, mo - 1, d - 1));
    [y, mo, d] = [prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate()];
  } else if (input.day === "earlier") {
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.date?.trim() ?? "");
    if (!dm) return { error: "date" };
    [y, mo, d] = [Number(dm[1]), Number(dm[2]), Number(dm[3])];
  }
  const at = wallToUtc(y, mo, d, h, mi, 0, tz);
  if (at - now.getTime() > ROUND_UP_MS) return { error: "future" };
  const iso = new Date(Math.min(at, now.getTime())).toISOString();
  const label =
    input.day === "today"
      ? fmt(t.start.when.today, { time: formatCaseTime(iso, tz) })
      : input.day === "yesterday"
        ? fmt(t.start.when.yesterday, { time: formatCaseTime(iso, tz) })
        : formatCaseTime(iso, tz, true);
  return { iso, label };
}

/** The payment instant for an "HH:MM" wall time in `tz` (see resolveScamTime). */
export function scamAtFromWallTime(hhmm: string, tz: string, now: Date = new Date()): string | null {
  return resolveScamTime(hhmm, tz, now)?.iso ?? null;
}

export const COUNTRY_ZONES: Record<"in" | "id", string[]> = {
  in: ["Asia/Kolkata", "Asia/Calcutta"],
  id: ["Asia/Jakarta", "Asia/Pontianak", "Asia/Makassar", "Asia/Ujung_Pandang", "Asia/Jayapura"],
};
const COUNTRY_DEFAULT_ZONE = { in: "Asia/Kolkata", id: "Asia/Jakarta" } as const;

/**
 * The case's default zone: the phone's when it is one of the country's zones, otherwise the country's main zone
 * (a phone on another zone would make every chat time disagree with the receipt). Demo cases always use the
 * country's zone (`force`).
 */
export function zoneForCountry(country: "in" | "id" | null, device: string, force = false): { tz: string; switched: boolean } {
  if (!country) return { tz: device, switched: false };
  if (!force && COUNTRY_ZONES[country].includes(device)) return { tz: device, switched: false };
  const tz = COUNTRY_DEFAULT_ZONE[country];
  return { tz, switched: tz !== device };
}

/** A time zone name the browser understands. */
export function isValidTimeZone(tz: string): boolean {
  if (!tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

/** "9:41 PM" (or "Sun 29 Nov, 9:41 PM" when `withDay`) in the case's zone (the one format: lib/case/format). */
export function formatCaseTime(iso: string, tz: string, withDay = false): string {
  return withDay ? formatDayTime(iso, tz) : formatClock(iso, tz);
}
