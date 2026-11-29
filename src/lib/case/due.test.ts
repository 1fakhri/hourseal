import { describe, expect, it } from "vitest";
import type { LocalCase } from "@/lib/store/db";
import { deadline } from "@/lib/playbooks/deadlines";
import { caseDeadlines, timeLeft } from "./due";

const base: LocalCase = {
  id: "c1",
  country: "in",
  role: "victim",
  tz: "Asia/Kolkata",
  openedAt: "2026-11-27T10:00:00.000Z", // a Friday, 15:30 IST
  scamAt: "2026-11-27T09:50:00.000Z",
  isDemo: false,
  status: "evidence",
};

describe("timeLeft", () => {
  it("hours (rounded down), then minutes, then time's up", () => {
    expect(timeLeft(17 * 3600_000 + 59 * 60_000)).toBe("17 h left");
    expect(timeLeft(59 * 60_000 + 30_000)).toBe("59 min left");
    expect(timeLeft(20_000)).toBe("1 min left");
    expect(timeLeft(0)).toBe("time's up");
  });
});

describe("caseDeadlines (India)", () => {
  it("portal: 24 h from opening when 1930 has not been called yet", () => {
    const now = new Date("2026-11-27T17:00:00.000Z"); // 7 h after opening
    const [portal] = caseDeadlines(base, now);
    expect(portal.id).toBe("portal-24h");
    expect(portal.text).toBe("Register on the portal within 24 h: 17 h left");
    expect(portal.due).toBe("2026-11-28T10:00:00.000Z");
    expect(portal.overdue).toBe(false);
  });
  it("portal: counts from the 1930 call once it is marked done", () => {
    const now = new Date("2026-11-27T17:00:00.000Z");
    const [portal] = caseDeadlines({ ...base, calledAt: "2026-11-27T12:00:00.000Z" }, now);
    expect(portal.text).toBe("Register on the portal within 24 h: 19 h left");
  });
  it("bank letter: 3 working days from the payment, with the day named in the case's zone", () => {
    const now = new Date("2026-11-27T17:00:00.000Z");
    const bank = caseDeadlines(base, now)[1];
    const due = deadline(base.scamAt!, { workingDays: 3 }, base.tz);
    expect(bank.due).toBe(due.toISOString());
    expect(bank.text).toBe("Bank letter due in 3 working days: by Wed 2 Dec");
  });
  it("bank letter falls back to the opening time without a scam time", () => {
    const bank = caseDeadlines({ ...base, scamAt: undefined }, new Date("2026-11-27T17:00:00.000Z"))[1];
    expect(bank.due).toBe(deadline(base.openedAt, { workingDays: 3 }, base.tz).toISOString());
  });
  it("overdue items say so plainly", () => {
    const later = new Date("2026-12-05T00:00:00.000Z");
    const [portal, bank] = caseDeadlines(base, later);
    expect(portal.overdue).toBe(true);
    expect(portal.text).toBe("Register on the portal within 24 h: time's up, do it now");
    expect(bank.text).toBe("Bank letter was due by Wed 2 Dec: send it now");
  });
});

describe("caseDeadlines (Indonesia)", () => {
  it("IASC within the hour of the payment", () => {
    const c: LocalCase = { ...base, country: "id", tz: "Asia/Jakarta" };
    const [iasc] = caseDeadlines(c, new Date("2026-11-27T10:12:00.000Z"));
    expect(iasc.id).toBe("iasc-1h");
    expect(iasc.text).toBe("Report to IASC within the hour: 38 min left");
    const [late] = caseDeadlines(c, new Date("2026-11-27T12:00:00.000Z"));
    expect(late.text).toBe("Report to IASC within the hour: the hour has passed, report now anyway");
  });
});
