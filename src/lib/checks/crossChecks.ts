// Cross-checks between two sources (receipt vs chat). Only these produce "mismatch".
// A missing value on either side is never a mismatch: it is needs-check.
import type { CheckResult } from "./types";

export type CountryCode = "in" | "id";

// ---- money ----
const toCents = (s: string): number | null => {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0") : null;
};

function group(int: string, country: CountryCode): string {
  if (country === "id") return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (int.length <= 3) return int;
  return int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + int.slice(-3);
}

/** Display form: India "₹1,49,999" (".50" kept when not whole), Indonesia "Rp 2.500.000". */
export function formatMoney(normalized: string, country: CountryCode): string {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized.trim());
  if (!m) return normalized;
  const frac = m[2] && Number(m[2]) !== 0 ? m[2].padEnd(2, "0") : "";
  const int = group(String(Number(m[1])), country);
  return country === "id" ? `Rp ${int}${frac ? "," + frac : ""}` : `₹${int}${frac ? "." + frac : ""}`;
}

/**
 * An amount as a receipt prints it, for a depicted receipt (the slip on Check): the decimals that were read are kept
 * ("₹49,999.00"), where HourSeal's own text drops zero paise (formatMoney, "₹49,999").
 */
export function formatMoneyPrinted(normalized: string, country: CountryCode): string {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized.trim());
  if (!m) return normalized;
  const frac = m[2] ? m[2].padEnd(2, "0") : "";
  const int = group(String(Number(m[1])), country);
  return country === "id" ? `Rp ${int}${frac ? "," + frac : ""}` : `₹${int}${frac ? "." + frac : ""}`;
}

export function crossCheckAmount(receipt: string | null, chat: string[], country: CountryCode = "in"): CheckResult {
  const r = receipt ? toCents(receipt) : null;
  if (r === null) return { status: "needs-check", reason: "There is no receipt amount to compare with the chat." };
  const chatCents = chat.map((c) => ({ raw: c, cents: toCents(c) })).filter((c) => c.cents !== null);
  if (!chatCents.length) return { status: "needs-check", reason: "The chat does not state this amount, so only the receipt backs it." };
  if (chatCents.some((c) => c.cents === r)) return { status: "ok" };
  // report the chat amount closest to the receipt
  const dist = (c: number) => (c > r ? c - r : r - c);
  const best = chatCents.reduce((a, b) => (dist(b.cents!) < dist(a.cents!) ? b : a));
  return {
    status: "mismatch",
    reason: `The receipt says ${formatMoney(receipt!, country)}; the chat says ${formatMoney(best.raw, country)}`,
    other: best.raw,
  };
}

// ---- time ----
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function zoneOffsetMs(utc: number, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(new Date(utc)).map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utc / 1000) * 1000;
}

export function wallToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  let off = zoneOffsetMs(wall, tz);
  off = zoneOffsetMs(wall - off, tz);
  return wall - off;
}

const ZONE_OFFSET: Record<string, number> = { WIB: 7, WITA: 8, WIT: 9, IST: 5.5, UTC: 0, GMT: 0 };

/** Receipt or chat time to epoch ms. Accepts ISO (with or without offset), "20 Nov 2026, 9:41 PM" and "20/11/2026 21:41:35 WIB". */
export function parseTime(value: string, tz: string): number | null {
  const v = value.trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(v) && !Number.isNaN(Date.parse(v))) return Date.parse(v);
  let y: number, mo: number, d: number, h: number, mi: number, s = 0, zone: string | undefined;
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (m) [y, mo, d, h, mi, s] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
  else if (
    (m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp])\.?[Mm]\.?(?:\s+([A-Z]{2,4}))?$/.exec(v))
  ) {
    mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    if (!mo) return null;
    [y, d, mi, s] = [+m[3], +m[1], +m[5], +(m[6] ?? 0)];
    h = (+m[4] % 12) + (m[7].toLowerCase() === "p" ? 12 : 0);
    zone = m[8];
  } else if (
    (m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s+([A-Z]{2,4}))?$/.exec(v))
  ) {
    [d, mo, y, h, mi, s] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
    zone = m[7];
  } else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  if (zone && ZONE_OFFSET[zone] !== undefined) return Date.UTC(y, mo - 1, d, h, mi, s) - ZONE_OFFSET[zone] * 3600_000;
  return wallToUtc(y, mo, d, h, mi, s, tz);
}

function words(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.floor(min / 60), r = min % 60;
  if (h >= 48) return `${Math.round(h / 24)} days`;
  return `${h} hour${h === 1 ? "" : "s"}${r ? ` ${r} minutes` : ""}`;
}

/** receiptAt vs the chat message times where the payment happens. Within tolerance of any one of them is ok. */
export function crossCheckTime(
  receiptAt: string | null,
  chatTimes: string[],
  toleranceMin = 10,
  tz = "Asia/Kolkata",
): CheckResult {
  const r = receiptAt ? parseTime(receiptAt, tz) : null;
  if (r === null) return { status: "needs-check", reason: "There is no readable receipt time to compare with the chat." };
  const times = chatTimes.map((raw) => ({ raw, ms: parseTime(raw, tz) })).filter((t): t is { raw: string; ms: number } => t.ms !== null);
  if (!times.length) return { status: "needs-check", reason: "The chat does not give a time for this payment." };
  const gap = (t: number) => Math.abs(t - r);
  const best = times.reduce((a, b) => (gap(b.ms) < gap(a.ms) ? b : a));
  if (gap(best.ms) <= toleranceMin * 60_000) return { status: "ok" };
  return {
    status: "mismatch",
    reason: `The receipt time is ${words(gap(best.ms))} ${r > best.ms ? "after" : "before"} the chat message about this payment.`,
    other: best.raw,
  };
}
