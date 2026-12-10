import { describe, expect, it } from "vitest";
import type { LocalCase } from "@/lib/store/db";
import { deadline } from "@/lib/playbooks/deadlines";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { formCount } from "@/lib/playbooks/render";
import type { ReviewField } from "@/lib/review/buildFields";
import { caseDeadlines, iascAllFiled, iascFormCount, timeLeft, toggleFiled } from "./due";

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
  it("hours and minutes, then minutes, then time's up", () => {
    expect(timeLeft(17 * 3600_000 + 59 * 60_000)).toBe("17 h 59 m left");
    expect(timeLeft(59 * 60_000 + 30_000)).toBe("59 min left");
    expect(timeLeft(20_000)).toBe("1 min left");
    expect(timeLeft(0)).toBe("time's up");
  });
});

describe("caseDeadlines (India)", () => {
  it("portal: before the 1930 call there is no countdown, only the rule", () => {
    const now = new Date("2026-11-27T17:00:00.000Z");
    const [portal] = caseDeadlines(base, now);
    expect(portal.id).toBe("portal-24h");
    expect(portal.pending).toBe(true);
    expect(portal.text).toBe("Register on the portal within 24 hours of your 1930 call");
    expect(portal.left).toBeUndefined();
    expect(portal.overdue).toBe(false);
  });

  it("portal: after the call, an absolute deadline that only counts down", () => {
    const c = { ...base, calledAt: "2026-11-27T13:35:00.000Z" }; // 7:05 PM IST
    const a = caseDeadlines(c, new Date("2026-11-27T13:35:30.000Z"))[0];
    expect(a.text).toBe("Register on the portal by 7:05 PM tomorrow");
    expect(a.left).toBe("23 h 59 m left");
    expect(a.note).toBe("The 24 hours count from your call at 7:05 PM.");
    expect(a.due).toBe("2026-11-28T13:35:00.000Z");
    const b = caseDeadlines(c, new Date("2026-11-27T17:35:00.000Z"))[0]; // 11:05 PM the same evening
    expect(b.left).toBe("20 h left");
    expect(b.text).toBe(a.text); // the deadline itself never moves
  });

  it("bank letter: 3 working days from the payment, with the day named in the case's zone", () => {
    const now = new Date("2026-11-27T17:00:00.000Z");
    const bank = caseDeadlines(base, now)[1];
    const due = deadline(base.scamAt!, { workingDays: 3 }, base.tz);
    expect(bank.due).toBe(due.toISOString());
    expect(bank.text).toBe("Send the letter to your bank by Wed 2 Dec, 3:20 PM");
    expect(bank.note).toBe("3 working days from your payment. Weekends and public holidays don't count.");
  });

  it("bank letter falls back to the opening time without a scam time", () => {
    const bank = caseDeadlines({ ...base, scamAt: undefined }, new Date("2026-11-27T17:00:00.000Z"))[1];
    expect(bank.due).toBe(deadline(base.openedAt, { workingDays: 3 }, base.tz).toISOString());
  });

  it("overdue items say so plainly", () => {
    const later = new Date("2026-12-05T00:00:00.000Z");
    const [portal, bank] = caseDeadlines({ ...base, calledAt: "2026-11-27T13:35:00.000Z" }, later);
    expect(portal.overdue).toBe(true);
    expect(portal.text).toBe("Register on the portal now: the 24 hours have passed");
    expect(bank.text).toBe("The bank letter was due by Wed 2 Dec: send it now");
  });
});

describe("caseDeadlines (Indonesia)", () => {
  it("IASC within the hour of the payment", () => {
    const c: LocalCase = { ...base, country: "id", tz: "Asia/Jakarta" };
    const [iasc] = caseDeadlines(c, new Date("2026-11-27T10:12:00.000Z"));
    expect(iasc.id).toBe("iasc-1h");
    expect(iasc.text).toBe("Report to IASC by 5:50 PM today");
    expect(iasc.left).toBe("38 min left");
    const [late] = caseDeadlines(c, new Date("2026-11-27T12:00:00.000Z"));
    expect(late.text).toBe("The first hour has passed. Report to IASC now anyway: it still helps.");
    expect(late.overdue).toBe(true);
  });
});

describe("Indonesia: the IASC item once filed (UI gate 2, M14; fix round 1, Important 2)", () => {
  const c = { id: "x", country: "id", role: "victim", tz: "Asia/Jakarta", openedAt: "2026-11-20T14:00:00.000Z", status: "report" } as LocalCase;
  const now = new Date("2026-11-20T14:30:00.000Z");

  it("one form: filing it drops the countdown and names the form", () => {
    expect(caseDeadlines(c, now, 1)[0]).toMatchObject({ id: "iasc-1h", left: "30 min left" });
    const one = { ...c, iascFiled: toggleFiled(undefined, 1) };
    expect(caseDeadlines(one, now, 1)).toEqual([expect.objectContaining({ id: "iasc-1h", text: "Reported to IASC: form 1 filed", overdue: false })]);
    expect(caseDeadlines(one, now, 1)[0].left).toBeUndefined();
    expect(toggleFiled([1, 2], 1)).toEqual([2]);
  });

  it("two forms, one filed: still due, the countdown running, the filed form named", () => {
    const one = { ...c, iascFiled: [1] };
    const [item] = caseDeadlines(one, now, 2);
    expect(item).toMatchObject({ id: "iasc-1h", text: "Report to IASC by 10:00 PM today", left: "30 min left", overdue: false });
    expect(item.note).toBe("Form 1 of 2 marked filed. File the rest within the hour.");
    // form 2 alone is not done either; after the hour it is overdue, still with the note
    expect(caseDeadlines({ ...c, iascFiled: [2] }, now, 2)[0].left).toBe("30 min left");
    const late = caseDeadlines(one, new Date("2026-11-20T15:30:00.000Z"), 2)[0];
    // after the hour the note never says "within the hour" (U3): the rest is due now
    expect(late).toMatchObject({ overdue: true, note: "Form 1 of 2 marked filed. File the rest now." });
    const lateMany = caseDeadlines({ ...c, iascFiled: [1, 2] }, new Date("2026-11-20T15:30:00.000Z"), 3)[0];
    expect(lateMany).toMatchObject({ overdue: true, note: "Forms 1, 2 of 3 marked filed. File the rest now." });
    expect(caseDeadlines({ ...c, iascFiled: [1, 2] }, now, 3)[0].note).toBe("Forms 1, 2 of 3 marked filed. File the rest within the hour.");
  });

  it("two forms, both filed: done", () => {
    const both = { ...c, iascFiled: toggleFiled([2], 1) };
    expect(caseDeadlines(both, now, 2)).toEqual([expect.objectContaining({ id: "iasc-1h", text: "Reported to IASC: forms 1, 2 filed", overdue: false })]);
    expect(caseDeadlines(both, now, 2)[0].left).toBeUndefined();
  });

  it("never done while the form count is unknown (still loading)", () => {
    expect(caseDeadlines({ ...c, iascFiled: [1] }, now)[0].left).toBe("30 min left");
    expect(iascAllFiled([1], undefined)).toBe(false);
  });

  it("the count is the report's: one form per suspect account, one before any is known", () => {
    expect(iascFormCount([])).toBe(1);
    expect(iascFormCount(undefined)).toBe(1);
    expect(iascFormCount(undefined, false)).toBeUndefined();
    const acct = (value: string, idx: number) => ({ key: "suspect.account", value, idx, confirmed: true }) as unknown as ReviewField;
    const two = [acct("1234567890", 0), acct("9876543210", 1)];
    expect(iascFormCount(two)).toBe(2);
    expect(iascFormCount(two)).toBe(formCount(indonesiaPlaybook, two));
    // an account still waiting for the user's keep / remove is not a form yet (the report skips it too)
    expect(iascFormCount([acct("1234567890", 0), { ...acct("9876543210", 1), undecided: true } as ReviewField])).toBe(1);
  });
});
