import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseAmount, parseReceipt, type OcrResult } from "./receipt";

const fx = (n: string) =>
  JSON.parse(readFileSync(path.join(__dirname, "__fixtures__", n), "utf8")) as OcrResult;

describe("parseReceipt", () => {
  it("parses a UPI receipt", () => {
    const f = parseReceipt(fx("upi-receipt.ocr.json"), "IN");
    expect(f.amount?.value).toBe("49999.00");
    expect(f.currency?.value).toBe("INR");
    expect(f.ref?.value).toBe("418297365012");
    expect(f.payee?.value).toBe("secure.helpdesk.mh@okaxis");
    expect(f.time?.value).toBe("2026-11-20T21:41:00+05:30");
    expect(f.payer?.value).toMatch(/Meera/);
    expect(f.bank?.value).toBe("Kotak Mahindra Bank");
    // every found value keeps the crop it came from
    for (const k of ["amount", "ref", "payee", "time"] as const) {
      const b = f[k]!.bbox!;
      expect(b.x1).toBeGreaterThan(b.x0);
      expect(b.y1).toBeGreaterThan(b.y0);
    }
    expect(f.amount!.bbox!.y0).toBeLessThan(f.ref!.bbox!.y0);
  });

  it("parses a BCA transfer receipt", () => {
    const f = parseReceipt(fx("bca-receipt.ocr.json"), "ID");
    expect(f.amount?.value).toBe("2500000");
    expect(f.currency?.value).toBe("IDR");
    expect(f.ref?.value).toBe("20261120214135881");
    expect(f.account?.value).toBe("771200983" + "41");
    expect(f.payeeName?.value).toBe("PT Layanan Nasabah");
    expect(f.bank?.value).toBe("BRI");
    expect(f.time?.value).toBe("2026-11-20T21:41:35+07:00");
  });

  it("missing fields become needs-check (null, never throws)", () => {
    const f = parseReceipt(fx("partial.ocr.json"), "IN");
    expect(f.amount).toBeNull();
    expect(f.currency).toBeNull();
    expect(f.ref?.value).toBe("418297365012");
    expect(() => parseReceipt({ text: "", words: [] }, "IN")).not.toThrow();
    expect(() => parseReceipt({ text: "???", words: [{ text: "???", bbox: { x0: 0, y0: 0, x1: 1, y1: 1 }, conf: 1 }] }, "ID")).not.toThrow();
    const e = parseReceipt({ text: "", words: [] }, "ID");
    expect(Object.values(e).every((v) => v === null)).toBe(true);
  });

  it("amount parsing handles ₹49,999.00 and Rp 2.500.000", () => {
    expect(parseAmount("₹49,999.00")).toEqual({ value: "49999.00", currency: "INR" });
    expect(parseAmount("₹ 1,49,999")).toEqual({ value: "149999", currency: "INR" });
    expect(parseAmount("Rs. 500")).toEqual({ value: "500", currency: "INR" });
    expect(parseAmount("INR 50,000")).toEqual({ value: "50000", currency: "INR" });
    expect(parseAmount("Rp 2.500.000")).toEqual({ value: "2500000", currency: "IDR" });
    expect(parseAmount("Rp2.500.000,00")).toEqual({ value: "2500000.00", currency: "IDR" });
    expect(parseAmount("IDR 2,500,000")).toEqual({ value: "2500000", currency: "IDR" });
    expect(parseAmount("no money here")).toBeNull();
  });
});
