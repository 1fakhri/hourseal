import { wallToUtc, zoneOffsetMs } from "@/lib/checks/crossChecks";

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

/**
 * The scam time as an ISO instant from an "HH:MM" wall time in `tz`: today, or yesterday when that time
 * has not happened yet today (a payment can't be in the future). null when the input isn't a time.
 */
export function scamAtFromWallTime(hhmm: string, tz: string, now: Date = new Date()): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const [h, mi] = [Number(m[1]), Number(m[2])];
  if (h > 23 || mi > 59) return null;
  const wall = new Date(now.getTime() + zoneOffsetMs(now.getTime(), tz));
  const [y, mo, d] = [wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate()];
  let at = wallToUtc(y, mo, d, h, mi, 0, tz);
  if (at > now.getTime() + 60_000) {
    const prev = new Date(Date.UTC(y, mo - 1, d - 1));
    at = wallToUtc(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), h, mi, 0, tz);
  }
  return new Date(at).toISOString();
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

/** "9:41 PM" (or "Sun 29 Nov, 9:41 PM" when `withDay`) in the case's zone. */
export function formatCaseTime(iso: string, tz: string, withDay = false): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}),
  })
    .format(new Date(iso))
    .replace(/\b(am|pm)\b/, (s) => s.toUpperCase());
}
