import { wallToUtc, zoneOffsetMs } from "@/lib/checks/crossChecks";
import type { DeadlineRule } from "./types";

/**
 * Due time for a rule, in the case's time zone.
 * `{ hours }` is elapsed time. `{ workingDays }` adds weekdays (Saturday and Sunday are skipped) and keeps
 * the same wall-clock time. Public holidays are NOT modelled: a bank's real deadline can be later.
 */
export function deadline(openedAt: Date | string, rule: DeadlineRule, tz: string): Date {
  const start = new Date(openedAt);
  if ("hours" in rule) return new Date(start.getTime() + rule.hours * 3600_000);
  const wall = new Date(start.getTime() + zoneOffsetMs(start.getTime(), tz)); // UTC fields hold the local wall time
  const [h, mi, s] = [wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds()];
  const day = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()));
  let left = rule.workingDays;
  while (left > 0) {
    day.setUTCDate(day.getUTCDate() + 1);
    const dow = day.getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return new Date(
    wallToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, mi, s, tz) + (start.getTime() % 1000),
  );
}
