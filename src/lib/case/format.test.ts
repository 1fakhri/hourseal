// F3: one date and time format for every screen and document (the case's local time first; UTC only as detail).
import { describe, expect, it } from "vitest";
import { formatClock, formatDay, formatDayTime, formatLeft, formatRelative, formatWhen, sincePaid } from "./format";

const IST = "Asia/Kolkata";
const at = "2026-11-29T13:35:00.000Z"; // Sun 29 Nov 2026, 7:05 PM IST

describe("one format", () => {
  it("full, clock, day and day+time", () => {
    expect(formatWhen(at, IST)).toBe("29 Nov 2026, 7:05 PM");
    expect(formatClock(at, IST)).toBe("7:05 PM");
    expect(formatDay(at, IST)).toBe("Sun 29 Nov");
    expect(formatDayTime(at, IST)).toBe("Sun 29 Nov, 7:05 PM");
    expect(formatWhen("2026-11-20T00:05:00+05:30", IST)).toBe("20 Nov 2026, 12:05 AM");
  });

  it("relative to now: today, tomorrow, yesterday, else the day", () => {
    const now = new Date("2026-11-29T14:00:00.000Z");
    expect(formatRelative(at, IST, now)).toBe("7:05 PM today");
    expect(formatRelative("2026-11-30T13:35:00.000Z", IST, now)).toBe("7:05 PM tomorrow");
    expect(formatRelative("2026-11-28T13:35:00.000Z", IST, now)).toBe("7:05 PM yesterday");
    expect(formatRelative("2026-12-02T13:35:00.000Z", IST, now)).toBe("Wed 2 Dec, 7:05 PM");
  });

  it("time left: hours and minutes, minutes, days", () => {
    expect(formatLeft(23 * 3600_000 + 59 * 60_000 + 30_000)).toBe("23 h 59 m left");
    expect(formatLeft(5 * 3600_000)).toBe("5 h left");
    expect(formatLeft(59 * 60_000 + 30_000)).toBe("59 min left");
    expect(formatLeft(20_000)).toBe("1 min left");
    expect(formatLeft(2 * 86_400_000 + 3 * 3600_000)).toBe("2 days 3 h left");
    expect(formatLeft(0)).toBe("time's up");
  });

  it("since you paid: nothing in the first hour, then hours, then days", () => {
    const paid = "2026-11-20T16:11:00.000Z";
    expect(sincePaid(paid, new Date(Date.parse(paid) + 50 * 60_000))).toBeNull();
    expect(sincePaid(paid, new Date(Date.parse(paid) + 3 * 3600_000))).toBe("3 hours since you paid");
    expect(sincePaid(paid, new Date(Date.parse(paid) + 9 * 86_400_000 + 3600_000))).toBe("9 days since you paid");
    expect(sincePaid(paid, new Date(Date.parse(paid) + 26 * 3600_000))).toBe("1 day since you paid");
  });
});
