// The one date, time and amount format for every screen and generated document: the case's own zone, local time
// first ("20 Nov 2026, 9:41 PM"); UTC only as secondary detail where a certificate needs it. Amounts in the
// country's style.
import { formatMoney, parseTime, type CountryCode } from "@/lib/checks/crossChecks";

type Parts = { day: string; month: string; year: string; weekday: string; hour: string; minute: string; period: string; ymd: string };

function partsOf(ms: number, tz: string): Parts {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  const n = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return {
    day: p.day,
    month: p.month,
    year: p.year,
    weekday: p.weekday,
    hour: p.hour === "0" ? "12" : p.hour,
    minute: p.minute,
    period: String(p.dayPeriod).toUpperCase(),
    ymd: `${n.year}-${n.month}-${n.day}`,
  };
}

const msOf = (value: string, tz: string): number | null => parseTime(value, tz);
const clockOf = (p: Parts) => `${p.hour}:${p.minute} ${p.period}`;

/** "20 Nov 2026, 9:41 PM" in the case's zone; the input as is when it is not a time. */
export function formatWhen(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  return `${p.day} ${p.month} ${p.year}, ${clockOf(p)}`;
}

/** "20 Nov, 9:41 PM" in the case's zone (chat bubbles). */
export function formatShortWhen(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  return `${p.day} ${p.month}, ${clockOf(p)}`;
}

/** "9:41 PM, 20 Nov" in the case's zone (the case file: the time first, then the day). */
export function formatClockDay(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  return `${clockOf(p)}, ${p.day} ${p.month}`;
}

/** "9:41 PM" in the case's zone. */
export function formatClock(value: string, tz: string): string {
  const ms = msOf(value, tz);
  return ms === null ? value : clockOf(partsOf(ms, tz));
}

/** "Wed 2 Dec" in the case's zone. */
export function formatDay(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Sun 29 Nov, 7:05 PM" in the case's zone. */
export function formatDayTime(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  return `${p.weekday} ${p.day} ${p.month}, ${clockOf(p)}`;
}

/** "7:05 PM today" / "7:05 PM tomorrow" / "7:05 PM yesterday", else "Wed 2 Dec, 7:05 PM". */
export function formatRelative(value: string, tz: string, now: Date = new Date()): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  const day = (d: number) => partsOf(now.getTime() + d * 86_400_000, tz).ymd;
  if (p.ymd === day(0)) return `${clockOf(p)} today`;
  if (p.ymd === day(1)) return `${clockOf(p)} tomorrow`;
  if (p.ymd === day(-1)) return `${clockOf(p)} yesterday`;
  return `${p.weekday} ${p.day} ${p.month}, ${clockOf(p)}`;
}

/** "23 h 59 m left", "5 h left", "59 min left", "2 days 3 h left", or "time's up" (rounded down). */
export function formatLeft(ms: number): string {
  if (ms <= 0) return "time's up";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)} min left`;
  const h = Math.floor(min / 60);
  if (h >= 48) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return `${d} days${rh ? ` ${rh} h` : ""} left`;
  }
  const m = min % 60;
  return `${h} h${m ? ` ${m} m` : ""} left`;
}

/** The short name of a case's zone ("IST", "WIB"); else the platform's own ("GMT+4"). */
export function zoneAbbr(value: string, tz: string): string {
  const own = ID_ZONE[tz] ?? (tz === "Asia/Kolkata" || tz === "Asia/Calcutta" ? "IST" : undefined);
  if (own) return own;
  const ms = msOf(value, tz);
  const part = new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(ms ?? Date.now())).find((x) => x.type === "timeZoneName");
  return part?.value ?? tz;
}

/** "7:13 AM IST, 11 Dec 2026": a sealed moment, local time first (the Sealed page's proof line, taste-1 ruling 9). */
export function formatSealed(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = partsOf(ms, tz);
  return `${clockOf(p)} ${zoneAbbr(value, tz)}, ${p.day} ${p.month} ${p.year}`;
}

/** "29 Nov 2026, 14:03:07 UTC": a certificate's secondary detail; the same text on the server and in the browser. */
export function formatUtc(iso: string | Date): string {
  const s = new Date(iso).toLocaleString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return `${s} UTC`;
}

export const formatAmount = (value: string, country: CountryCode) => formatMoney(value, country);

/** The one file size format: the pack page, the verify page and the PDF certificate show the same size for a file. */
export const humanSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

// ---- Indonesian documents (the police chronology): "20 November 2026 pukul 21.41 WIB" ----
const ID_MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const ID_ZONE: Record<string, string> = { "Asia/Jakarta": "WIB", "Asia/Pontianak": "WIB", "Asia/Makassar": "WITA", "Asia/Ujung_Pandang": "WITA", "Asia/Jayapura": "WIT" };

function idParts(ms: number, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return { date: `${Number(p.day)} ${ID_MONTHS[Number(p.month) - 1]} ${p.year}`, clock: `${p.hour}.${p.minute}` };
}

const ID_MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** "30 Nov 2026, 04.51 WIB" in the case's zone: the short Indonesian form for IASC's fields. */
export function formatWhenIdShort(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  const zone = ID_ZONE[tz];
  return `${Number(p.day)} ${ID_MONTHS_SHORT[Number(p.month) - 1]} ${p.year}, ${p.hour}.${p.minute}${zone ? ` ${zone}` : ""}`;
}

/** "21.41 WIB" in the case's zone: a transfer's time beside the IASC forms, written as the forms write it. */
export function formatClockId(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const zone = ID_ZONE[tz];
  return `${idParts(ms, tz).clock}${zone ? ` ${zone}` : ""}`;
}

/** "20 Nov 2026 pukul 21.19 WIB" in the case's zone: a line of the Indonesian chronology (UI gate 2, B3). */
export function formatChronoId(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = idParts(ms, tz);
  const [d, m, y] = p.date.split(" ");
  const zone = ID_ZONE[tz];
  return `${d} ${ID_MONTHS_SHORT[ID_MONTHS.indexOf(m)]} ${y} pukul ${p.clock}${zone ? ` ${zone}` : ""}`;
}

/** "20 November 2026" in the case's zone (Indonesian). */
export function formatDateId(value: string, tz: string): string {
  const ms = msOf(value, tz);
  return ms === null ? value : idParts(ms, tz).date;
}

/** "20 November 2026 pukul 21.41 WIB" in the case's zone (Indonesian; the zone name only for Indonesian zones). */
export function formatWhenId(value: string, tz: string): string {
  const ms = msOf(value, tz);
  if (ms === null) return value;
  const p = idParts(ms, tz);
  const zone = ID_ZONE[tz];
  return `${p.date} pukul ${p.clock}${zone ? ` ${zone}` : ""}`;
}
