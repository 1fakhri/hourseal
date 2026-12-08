import { describe, expect, it } from "vitest";
import type { ReviewField } from "@/lib/review/buildFields";
import { caseSummary, maskPayee } from "./summary";

const field = (key: ReviewField["key"], value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
  id: key,
  key,
  label: key,
  value,
  source: { kind: "user" },
  status: "ok" as ReviewField["status"],
  confirmed: true,
  ...extra,
});
const receipt = (f: Record<string, string>) => ({
  fileId: "r1",
  fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { value: v }])),
});

describe("maskPayee", () => {
  it("keeps the start of a UPI ID and its provider", () => {
    expect(maskPayee("rbi.safecustody@oksbi")).toBe("rb•••@oksbi");
    expect(maskPayee("ab@ybl")).toBe("a•••@ybl");
  });
  it("keeps only the last four digits of an account number", () => {
    expect(maskPayee("50100482916375")).toBe("account ending 6375");
    expect(maskPayee("5010 0482 9163 75")).toBe("account ending 6375");
  });
  it("never shows a number short enough to be read in full", () => {
    expect(maskPayee("1234")).toBeUndefined();
    expect(maskPayee("12345")).toBeUndefined();
    expect(maskPayee("")).toBeUndefined();
  });
  it("calls a phone number (an e-wallet payee) a phone, not an account", () => {
    expect(maskPayee("081234567890")).toBe("phone ending 7890");
    expect(maskPayee("+62 812-3456-7890")).toBe("phone ending 7890");
    expect(maskPayee("6281234567890")).toBe("phone ending 7890");
    expect(maskPayee("+91 98765 43210")).toBe("phone ending 3210");
    // an Indian account number stays an account
    expect(maskPayee("50100482916375")).toBe("account ending 6375");
  });
});

describe("caseSummary", () => {
  it("uses the confirmed details first: the amount the user kept and the scammer's UPI", () => {
    const s = caseSummary({
      country: "in",
      fields: [field("payment.amount", "49999"), field("suspect.upi", "rbi.safecustody@oksbi"), field("suspect.account", "50100482916375")],
      receipts: [receipt({ amount: "50000.00", payee: "someone.else@okaxis" })],
    });
    expect(s).toEqual({ amount: "₹49,999", payee: "rb•••@oksbi", line: "₹49,999 to rb•••@oksbi" });
  });
  it("falls back to the account when there is no UPI, and to the receipt before extraction", () => {
    expect(caseSummary({ country: "id", fields: [field("suspect.account", "8830 1234 5678")] }).line).toBe("To account ending 5678");
    const s = caseSummary({ country: "in", receipts: [receipt({ amount: "49999.00", payee: "secure.helpdesk.mh@okaxis" })] });
    expect(s.line).toBe("₹49,999 to se•••@okaxis");
  });
  it("shows the amount alone, or nothing, when that is all there is", () => {
    expect(caseSummary({ country: "id", receipts: [receipt({ amount: "2500000" })] }).line).toBe("Rp 2.500.000");
    expect(caseSummary({ country: "in" }).line).toBeUndefined();
  });
  it("reads only details the user confirmed; unconfirmed ones fall back to the receipt", () => {
    const s = caseSummary({
      country: "in",
      fields: [field("payment.amount", "50000", { confirmed: false }), field("suspect.upi", "not.yet@ybl", { confirmed: false })],
      receipts: [receipt({ amount: "49999.00", payee: "secure.helpdesk.mh@okaxis" })],
    });
    expect(s.line).toBe("₹49,999 to se•••@okaxis");
  });
  it("skips a receipt payee that is a name, not an identifier", () => {
    expect(caseSummary({ country: "in", receipts: [receipt({ amount: "500", payee: "Ramesh Kumar" })] }).line).toBe("₹500");
  });
});
