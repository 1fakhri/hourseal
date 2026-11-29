import { describe, expect, it } from "vitest";
import { formatElapsed, scamAtFromWallTime, wallTimeNow } from "./clock";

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
  it("a time later than now means yesterday", () => {
    expect(scamAtFromWallTime("23:30", "Asia/Kolkata", now)).toBe("2026-11-28T18:00:00.000Z");
  });
  it("rejects malformed input", () => {
    expect(scamAtFromWallTime("25:00", "Asia/Kolkata", now)).toBeNull();
    expect(scamAtFromWallTime("", "Asia/Kolkata", now)).toBeNull();
  });
});
