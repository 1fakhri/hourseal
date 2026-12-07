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
  it("never returns a short number or a phone in full", () => {
    expect(maskPayee("1234")).toBe("account ending 1234");
    expect(maskPayee("")).toBeUndefined();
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
  it("skips a receipt payee that is a name, not an identifier", () => {
    expect(caseSummary({ country: "in", receipts: [receipt({ amount: "500", payee: "Ramesh Kumar" })] }).line).toBe("₹500");
  });
});
