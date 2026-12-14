import { describe, expect, it } from "vitest";
import type { LocalCase } from "@/lib/store/db";
import type { ReviewField } from "@/lib/review/buildFields";
import { iascCaseFileRows, reportDueRows } from "./dueRows";

// report-in.html's case file, "What's due": the call, the portal, the bank letter, the seal; values from the deadlines
const PAID = "2026-11-20T16:11:00.000Z"; // Fri 20 Nov, 9:41 PM in Kolkata
const india = { id: "c1", country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: PAID, scamAt: PAID, status: "report" } as LocalCase;
const deadlines = [
  { id: "portal-24h", label: "Register", due: "2026-11-21T16:11:00.000Z", pending: true as const },
  { id: "bank-3wd", label: "Bank", due: "2026-11-25T18:29:00.000Z" },
];
const now = Date.parse("2026-11-20T17:00:00.000Z");

describe("reportDueRows", () => {
  it("India before the call: Call 1930 now, the portal waits on the call, the letter by its day, then the seal", () => {
    const rows = reportDueRows(india, deadlines, { now, bank: "Kotak Mahindra Bank" });
    expect(rows.map((r) => r.label)).toEqual(["Call 1930", "Register on cybercrime.gov.in", "Letter to Kotak Mahindra Bank", "Seal your evidence"]);
    expect(rows[0]).toMatchObject({ value: "Now", source: "The 24 hours start with your call" });
    expect(rows[1]).toMatchObject({ value: "Within 24 hours of your call", plain: true });
    expect(rows[2]).toMatchObject({ value: "By Wed 25 Nov", source: "3 working days" });
    expect(rows[3]).toMatchObject({ value: "Next, then the verify link goes in your letter", plain: true });
  });

  it("India after the call: when it was made, the portal's time left; sealed says its version; no bank, your bank", () => {
    const called = { ...india, calledAt: "2026-11-20T16:30:00.000Z" };
    const rows = reportDueRows(called, [{ ...deadlines[0], pending: undefined, due: "2026-11-21T16:30:00.000Z" }, deadlines[1]], { now, sealed: 2 });
    expect(rows[0].value).toBe("Called at 10:00 PM");
    expect(rows[1].value).toMatch(/^By /);
    expect(rows[1].source).toMatch(/left$/);
    expect(rows[2].label).toBe("Letter to your bank");
    expect(rows[3].value).toBe("Sealed, version 2");
  });

  it("an overdue deadline is flagged and says so", () => {
    const rows = reportDueRows(india, deadlines, { now: Date.parse("2026-11-26T00:00:00.000Z") });
    expect(rows[2]).toMatchObject({ flag: true, source: "Overdue, so do it now" });
  });

  it("Indonesia (report-id.html): each transfer and where it went, the total, your bank, the forms, the police", () => {
    const id = { ...india, country: "id", tz: "Asia/Jakarta" } as LocalCase;
    const f = (key: string, value: string, extra: object = {}) => ({ key, value, ...extra }) as ReviewField;
    const fields = [
      f("payment.amount", "2500000", { payIdx: 0 }),
      f("payment.time", "2026-11-20T14:41:00.000Z", { payIdx: 0 }),
      f("payment.amount", "1500000", { payIdx: 1 }),
      f("suspect.account", "7712 0100 9834 105", { payIdxs: [0] }),
      f("suspect.bank", "BRI"),
      f("suspect.account", "0231847562", { payIdxs: [1] }),
      f("suspect.bank", "BCA"),
      f("victim.bank", "BCA"),
      f("victim.account", "1234567764"),
    ];
    const rows = iascCaseFileRows(id, fields, 2);
    expect(rows.map((r) => r.label)).toEqual(["Transfer 1", "Transfer 2", "Total lost", "Your bank", "IASC forms", "Police"]);
    expect(rows[0]).toMatchObject({ value: "Rp 2.500.000", source: "BRI 4105, 21.41 WIB" });
    expect(rows[1]).toMatchObject({ value: "Rp 1.500.000", source: "BCA 7562" });
    expect(rows[2].value).toBe("Rp 4.000.000");
    expect(rows[3].value).toBe("BCA, account ending 7764");
    expect(rows[4]).toMatchObject({ value: "2 to file", source: "One per scammer's account" });
    expect(rows[5]).toMatchObject({ value: "Take the Kronologi Kejadian and the PDF", plain: true });
  });
});
