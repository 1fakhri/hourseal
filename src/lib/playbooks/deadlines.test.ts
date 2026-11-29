import { describe, expect, it } from "vitest";
import { deadline } from "./deadlines";

const TZ = "Asia/Kolkata";

describe("deadline", () => {
  it("3 working days from Friday 18:00 IST is Wednesday (same time)", () => {
    const fri = "2026-11-20T18:00:00+05:30"; // a Friday
    expect(new Date(fri).getUTCDay()).toBe(5);
    const due = deadline(fri, { workingDays: 3 }, TZ);
    expect(due.toISOString()).toBe(new Date("2026-11-25T18:00:00+05:30").toISOString());
    const dow = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long" }).format(due);
    expect(dow).toBe("Wednesday");
  });

  it("starting on a weekend counts from the next Monday", () => {
    const sat = "2026-11-21T10:00:00+05:30";
    expect(deadline(sat, { workingDays: 1 }, TZ).toISOString()).toBe(new Date("2026-11-23T10:00:00+05:30").toISOString());
  });

  it("24 hours from opening", () => {
    const opened = "2026-11-20T21:41:00+05:30";
    expect(deadline(opened, { hours: 24 }, TZ).toISOString()).toBe(new Date("2026-11-21T21:41:00+05:30").toISOString());
  });

  it("accepts a Date and works in another zone", () => {
    const due = deadline(new Date("2026-11-20T11:00:00Z"), { workingDays: 3 }, "Asia/Jakarta");
    expect(due.toISOString()).toBe("2026-11-25T11:00:00.000Z");
  });
});
