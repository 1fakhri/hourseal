// F3: one date and time format for every screen and document (the case's local time first; UTC only as detail).
import { describe, expect, it } from "vitest";
import { formatClock, formatClockId, formatDay, formatDayTime, formatLeft, formatRelative, formatSealed, formatWhen } from "./format";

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

});

describe("one file size format (final review: the pack page said 75 KB, verify 74.5 KB for the same receipt)", () => {
  it("the pack page, the verify page and the PDF certificate show the same size for the same file", async () => {
    const { humanSize } = await import("./format");
    const { formatSize } = await import("@/lib/verify/match");
    const receipt = 76_288; // 74.5 KiB
    expect(humanSize(receipt)).toBe("74.5 KB");
    for (const n of [0, 812, 1023, 1024, receipt, 1024 * 1024 - 1, 1024 * 1024, 5 * 1024 * 1024, 3_565_158]) expect(formatSize(n), String(n)).toBe(humanSize(n));
  });
});

describe("the sealed moment, local time first (the Sealed page's proof line)", () => {
  it("names the case's zone after the time, then the date", () => {
    expect(formatSealed("2026-12-11T01:43:04.000Z", "Asia/Kolkata")).toBe("7:13 AM IST, 11 Dec 2026");
    expect(formatSealed("2026-12-11T01:43:04.000Z", "Asia/Jakarta")).toBe("8:43 AM WIB, 11 Dec 2026");
    expect(formatSealed("2026-12-11T01:43:04.000Z", "Asia/Makassar")).toBe("9:43 AM WITA, 11 Dec 2026");
  });
});

describe("formatClockId (T6 fix round 1: the IASC case file's transfer times, as the forms write them)", () => {
  it("is the case zone's 24-hour clock with a dot and the zone's name", () => {
    expect(formatClockId("2026-11-20T14:41:00.000Z", "Asia/Jakarta")).toBe("21.41 WIB");
    expect(formatClockId("2026-11-20T14:41:00.000Z", "Asia/Makassar")).toBe("22.41 WITA");
  });
});
