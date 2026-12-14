import { describe, expect, it } from "vitest";
import { checkUtr } from "./utr";
import { checkIfsc } from "./ifsc";
import { checkUpi } from "./upi";
import { checkIdAccount, checkIdBank } from "./idBank";
import { crossCheckAmount, crossCheckTime, formatMoney, formatMoneyPrinted, parseTime } from "./crossChecks";

describe("validators", () => {
  it("UTR must be 12 digits", () => {
    expect(checkUtr("418297365012").status).toBe("ok");
    expect(checkUtr("4182 9736 5012").status).toBe("ok");
    expect(checkUtr("41829736501").status).toBe("needs-check");
    expect(checkUtr("4182973650123").status).toBe("needs-check");
    expect(checkUtr("41829736501A").status).toBe("needs-check");
  });
  it("IFSC pattern", () => {
    expect(checkIfsc("SBIN0001234").status).toBe("ok");
    expect(checkIfsc("sbin0001234").status).toBe("ok");
    expect(checkIfsc("SBIN1001234").status).toBe("needs-check");
    expect(checkIfsc("SBI0001234").status).toBe("needs-check");
  });
  it("UPI uses the shared detector", () => {
    expect(checkUpi("rbi.safecustody@oksbi").status).toBe("ok");
    expect(checkUpi("nohandle").status).toBe("needs-check");
    expect(checkUpi("a@b.com").status).toBe("needs-check"); // an e-mail address
    expect(checkUpi("x@ybl and more").status).toBe("needs-check");
  });
  it("unknown Indonesian bank is needs-check, not mismatch", () => {
    expect(checkIdBank("Bank Nusantara").status).toBe("needs-check");
    expect(checkIdAccount("Bank Nusantara", "1234567890").status).toBe("needs-check");
    expect(checkIdBank("Bank Central Asia").status).toBe("ok");
    expect(checkIdAccount("BCA", "1234567890").status).toBe("ok");
    expect(checkIdAccount("BCA", "12345").status).toBe("needs-check");
    expect(checkIdAccount("CIMB Niaga", "12345678901234").status).toBe("ok");
    expect(checkIdAccount("DANA", "081234567890").status).toBe("ok");
  });
});

describe("amount cross-check", () => {
  it('flags ₹49,999 vs ₹50,000 with reason "The receipt says ₹49,999; the chat says ₹50,000"', () => {
    const r = crossCheckAmount("49999.00", ["50000"]);
    expect(r.status).toBe("mismatch");
    expect(r.reason).toBe("The receipt says ₹49,999; the chat says ₹50,000");
  });
  it("equal amounts are ok across decimal forms; any matching chat amount is ok", () => {
    expect(crossCheckAmount("50000.00", ["50000"]).status).toBe("ok");
    expect(crossCheckAmount("50000", ["10000", "50000.00"]).status).toBe("ok");
  });
  it("missing receipt value is not a mismatch", () => {
    expect(crossCheckAmount(null, ["50000"]).status).toBe("needs-check");
    expect(crossCheckAmount("50000", []).status).toBe("needs-check");
  });
  it("formats by country", () => {
    expect(formatMoney("149999.00", "in")).toBe("₹1,49,999");
    expect(formatMoney("2500000", "id")).toBe("Rp 2.500.000");
    expect(formatMoney("499.5", "in")).toBe("₹499.50");
    expect(formatMoney("999", "in")).toBe("₹999");
  });
  it("formats as the receipt prints it, the decimals as read (a depicted receipt, V3 T5 fix round 1)", () => {
    expect(formatMoneyPrinted("49999.00", "in")).toBe("₹49,999.00");
    expect(formatMoneyPrinted("49999", "in")).toBe("₹49,999");
    expect(formatMoneyPrinted("2500000", "id")).toBe("Rp 2.500.000");
    expect(formatMoneyPrinted("2500000.00", "id")).toBe("Rp 2.500.000,00");
  });
  it("Indonesian mismatch reason uses Rp format", () => {
    expect(crossCheckAmount("2500000", ["2000000"], "id").reason).toBe(
      "The receipt says Rp 2.500.000; the chat says Rp 2.000.000",
    );
  });
});

describe("time cross-check", () => {
  it("time within 10 minutes after tz normalization is ok", () => {
    expect(crossCheckTime("20 Nov 2026, 9:41 PM", ["2026-11-20T21:45:00+05:30"], 10, "Asia/Kolkata").status).toBe("ok");
    expect(crossCheckTime("20/11/2026 21:41:35 WIB", ["2026-11-20T21:50:00+07:00"], 10, "Asia/Jakarta").status).toBe("ok");
    expect(crossCheckTime("20/11/2026 21:41:35 WIB", ["2026-11-20T14:45:00Z"], 10, "Asia/Jakarta").status).toBe("ok");
  });
  it("more than 10 minutes is a mismatch with a plain reason", () => {
    const r = crossCheckTime("20 Nov 2026, 9:41 PM", ["2026-11-20T20:00:00+05:30"], 10, "Asia/Kolkata");
    expect(r.status).toBe("mismatch");
    expect(r.reason).toMatch(/1 hour 41 minutes after/);
  });
  it("a timezone slip is caught (receipt zone differs from the chat's)", () => {
    expect(crossCheckTime("20/11/2026 21:41:35 WIB", ["2026-11-20T21:41:00+05:30"], 10, "Asia/Kolkata").status).toBe("mismatch");
  });
  it("missing receipt time is needs-check", () => {
    expect(crossCheckTime(null, ["2026-11-20T21:45:00+05:30"]).status).toBe("needs-check");
    expect(parseTime("garbage", "Asia/Kolkata")).toBeNull();
  });
});

import * as ifscMod from "./ifsc";
import { checkPhone } from "./phone";
describe("shared detector reuse", () => {
  it("ifsc.ts keeps no private IFSC regex", () => {
    expect("IFSC_RE" in ifscMod).toBe(false);
  });
  it("phone check uses the detector's PH classification", () => {
    expect(checkPhone("9876543210").status).toBe("ok");
    expect(checkPhone("+6281234567890").status).toBe("ok");
    expect(checkPhone("6281234567890").status).toBe("ok");
    expect(checkPhone("12345").status).toBe("needs-check");
  });
});
