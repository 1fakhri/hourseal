// F3: the case is titled by what's at stake once it is known ("₹49,999 sent by UPI"), else "Your case".
import { describe, expect, it } from "vitest";
import type { FieldKey, ReviewField } from "@/lib/review/buildFields";
import { caseTitle } from "./title";

let n = 0;
const fld = (key: FieldKey, value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
  id: `${key}:${++n}`, key, label: key, value, source: { kind: "user" }, status: "ok", confirmed: true, ...extra,
});

describe("caseTitle", () => {
  it("is null before anything was extracted", () => {
    expect(caseTitle(undefined, "in")).toBeNull();
    expect(caseTitle([fld("suspect.upi", "x@ybl")], "in")).toBeNull();
  });
  it("India, one UPI payment", () => {
    expect(caseTitle([fld("payment.amount", "49999.00", { payIdx: 0 }), fld("suspect.upi", "secure.helpdesk.mh@okaxis")], "in")).toBe("₹49,999 sent by UPI");
  });
  it("India, a bank transfer", () => {
    expect(caseTitle([fld("payment.amount", "50000"), fld("suspect.account", "50100482916375")], "in")).toBe("₹50,000 sent by bank transfer");
  });
  it("Indonesia, two transfers", () => {
    const fs = [fld("payment.amount", "2500000", { payIdx: 0 }), fld("payment.amount", "1500000", { payIdx: 1 }), fld("suspect.account", "7712 0098 341")];
    expect(caseTitle(fs, "id")).toBe("Rp 4.000.000 sent in 2 transfers");
  });
  it("an unreadable amount gives no title", () => {
    expect(caseTitle([fld("payment.amount", "about fifty")], "in")).toBeNull();
  });
});
