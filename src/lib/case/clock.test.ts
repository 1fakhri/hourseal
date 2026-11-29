import { describe, expect, it } from "vitest";
import { formatElapsed, resolvePaidAt, resolveScamTime, scamAtFromWallTime, wallTimeNow, zoneForCountry } from "./clock";

describe("zoneForCountry", () => {
  it("keeps the phone's zone when it is the country's; otherwise uses the country's zone", () => {
    expect(zoneForCountry("in", "Asia/Kolkata")).toEqual({ tz: "Asia/Kolkata", switched: false });
    expect(zoneForCountry("in", "Asia/Jakarta")).toEqual({ tz: "Asia/Kolkata", switched: true });
    expect(zoneForCountry("id", "Asia/Makassar")).toEqual({ tz: "Asia/Makassar", switched: false });
    expect(zoneForCountry("id", "Europe/London")).toEqual({ tz: "Asia/Jakarta", switched: true });
    expect(zoneForCountry(null, "Europe/London")).toEqual({ tz: "Europe/London", switched: false });
    expect(zoneForCountry("id", "Asia/Makassar", true)).toEqual({ tz: "Asia/Jakarta", switched: true });
  });
});

describe("formatElapsed", () => {
  it("mm:ss under an hour", () => {
    expect(formatElapsed(0)).toMatchObject({ text: "00:00", unit: "min" });
    expect(formatElapsed(65_400)).toMatchObject({ text: "01:05", unit: "min" });
    expect(formatElapsed(59 * 60_000 + 59_999)).toMatchObject({ text: "59:59", unit: "min" });
  });
  it("h:mm from an hour on (hours are not capped at 24)", () => {
    expect(formatElapsed(3600_000)).toMatchObject({ text: "1:00", unit: "h" });
    expect(formatElapsed(2 * 3600_000 + 7 * 60_000 + 30_000)).toMatchObject({ text: "2:07", unit: "h" });
    expect(formatElapsed(26 * 3600_000 + 5 * 60_000)).toMatchObject({ text: "26:05", unit: "h" });
  });
  it("never negative (a scam time a little in the future reads 00:00)", () => {
    expect(formatElapsed(-5_000).text).toBe("00:00");
  });
  it("has a spoken form for screen readers", () => {
    expect(formatElapsed(65_000).spoken).toBe("1 minute 5 seconds");
    expect(formatElapsed(2 * 3600_000 + 60_000).spoken).toBe("2 hours 1 minute");
  });
});

describe("scam time", () => {
  const now = new Date("2026-11-29T16:11:00Z"); // 21:41 in Kolkata, 23:11 in Jakarta
  it("the default is the wall time now in the case's zone", () => {
    expect(wallTimeNow("Asia/Kolkata", now)).toBe("21:41");
    expect(wallTimeNow("Asia/Jakarta", now)).toBe("23:11");
  });
  it("a time earlier today is today", () => {
    expect(scamAtFromWallTime("21:05", "Asia/Kolkata", now)).toBe("2026-11-29T15:35:00.000Z");
  });
  it("a time more than 2 h later than now means yesterday", () => {
    expect(scamAtFromWallTime("23:45", "Asia/Kolkata", now)).toBe("2026-11-28T18:15:00.000Z");
  });
  it("a rounded-up time (up to 2 h ahead) is today, clamped to now", () => {
    expect(scamAtFromWallTime("21:45", "Asia/Kolkata", now)).toBe(now.toISOString());
    expect(scamAtFromWallTime("23:41", "Asia/Kolkata", now)).toBe(now.toISOString());
  });
  it("rejects malformed input", () => {
    expect(scamAtFromWallTime("25:00", "Asia/Kolkata", now)).toBeNull();
    expect(scamAtFromWallTime("", "Asia/Kolkata", now)).toBeNull();
  });
});

describe("resolveScamTime (the day shown under the input)", () => {
  const now = new Date("2026-11-29T16:11:00Z"); // 21:41 in Kolkata
  it("today", () => {
    expect(resolveScamTime("21:40", "Asia/Kolkata", now)).toEqual({ iso: "2026-11-29T16:10:00.000Z", day: "today", label: "Today, 9:40 PM" });
  });
  it("a rounded-up time reads as today, at the time now", () => {
    expect(resolveScamTime("21:45", "Asia/Kolkata", now)).toEqual({ iso: now.toISOString(), day: "today", label: "Today, 9:41 PM" });
  });
  it("yesterday", () => {
    expect(resolveScamTime("23:50", "Asia/Kolkata", now)?.label).toBe("Yesterday, 11:50 PM");
    expect(resolveScamTime("23:50", "Asia/Kolkata", now)?.day).toBe("yesterday");
    expect(resolveScamTime("23:30", "Asia/Kolkata", now)?.day).toBe("today"); // 1 h 49 min ahead: rounded up
  });
  it("null for a malformed time", () => {
    expect(resolveScamTime("9:7", "Asia/Kolkata", now)).toBeNull();
  });
});

describe("resolvePaidAt (F3: earlier today, yesterday, or a date and time)", () => {
  const now = new Date("2026-11-29T15:40:00.000Z"); // Sun 29 Nov 2026, 9:10 PM IST
  const tz = "Asia/Kolkata";
  it("today: the time on today's date, clamped to now when a little ahead", () => {
    expect(resolvePaidAt({ day: "today", time: "19:05" }, tz, now)).toEqual({ iso: "2026-11-29T13:35:00.000Z", label: "Today, 7:05 PM" });
    expect(resolvePaidAt({ day: "today", time: "21:40" }, tz, now)).toEqual({ iso: now.toISOString(), label: "Today, 9:10 PM" });
  });
  it("today: a time far ahead of now is an error, not silently yesterday", () => {
    expect(resolvePaidAt({ day: "today", time: "23:45" }, tz, now)).toEqual({ error: "future" });
  });
  it("yesterday", () => {
    expect(resolvePaidAt({ day: "yesterday", time: "23:45" }, tz, now)).toEqual({ iso: "2026-11-28T18:15:00.000Z", label: "Yesterday, 11:45 PM" });
  });
  it("an earlier date and time", () => {
    expect(resolvePaidAt({ day: "earlier", date: "2026-11-20", time: "21:41" }, tz, now)).toEqual({ iso: "2026-11-20T16:11:00.000Z", label: "Fri 20 Nov, 9:41 PM" });
    expect(resolvePaidAt({ day: "earlier", date: "", time: "21:41" }, tz, now)).toEqual({ error: "date" });
    expect(resolvePaidAt({ day: "earlier", date: "2026-12-05", time: "21:41" }, tz, now)).toEqual({ error: "future" });
  });
  it("a bad time", () => {
    expect(resolvePaidAt({ day: "today", time: "25:00" }, tz, now)).toEqual({ error: "time" });
  });
});
