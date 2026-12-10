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
    // the plain "Bank ... a/c XXXX4821" row under "From" is the PAYER's bank and masked account, not the payee's
    expect(f.bank).toBeNull();
    expect(f.payerName?.value).toMatch(/Meera/);
    expect(f.payerBank?.value).toBe("Kotak Mahindra Bank");
    expect(f.payerAccount?.value).toBe("XXXX4821");
    expect(f.payerAccount?.bbox).toBeDefined();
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
    expect(f.account?.value).toBe("771201009834" + "105");
    expect(f.payeeName?.value).toBe("PT Layanan Nasabah");
    expect(f.bank?.value).toBe("BRI"); // "Bank tujuan": the receiving side
    // the payer's side (U4 item 3): "Dari" then a plain "Bank" row with the masked account
    expect(f.payerName?.value).toBe("Dewi Lestari");
    expect(f.payerBank?.value).toBe("BCA");
    expect(f.payerAccount?.value).toBe("XXXXXX7764");
    expect(f.time?.value).toBe("2026-11-20T21:41:35+07:00");
  });

  it("a payer bank row carries a masked account even without a From row; a to-side bank row stays the payee's", () => {
    const line = (text: string, y: number) => text.split(" ").map((w, i) => ({ text: w, bbox: { x0: i * 60, y0: y, x1: i * 60 + 50, y1: y + 20 }, conf: 95 }));
    const f = parseReceipt({ text: "", words: [...line("Bank HDFC Bank a/c XX1234", 0), ...line("Bank penerima SBI", 40)] }, "IN");
    expect(f.payerBank?.value).toBe("HDFC Bank");
    expect(f.payerAccount?.value).toBe("XX1234");
    expect(f.bank?.value).toBe("SBI");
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

  it("does not read letters-then-digits as a currency (false positives)", () => {
    for (const s of ["Transfers 2026", "Doctors 500", "Corp 5", "Rsvp 12", "Burp 300", "Ref 12345"]) {
      expect(parseAmount(s, "IN")).toBeNull();
      expect(parseAmount(s, "ID")).toBeNull();
    }
    const w = (text: string, y: number) => ({ text, bbox: { x0: 0, y0: y, x1: 50, y1: y + 20 }, conf: 90 });
    const f = parseReceipt({ text: "Doctors 500", words: [w("Doctors", 0), w("500", 0)] }, "IN");
    expect(f.amount).toBeNull();
  });

  it("accepts yen/euro as rupee only for India and flags it for checking", () => {
    expect(parseAmount("¥49,999.00", "IN")).toEqual({ value: "49999.00", currency: "INR", lookalike: true });
    expect(parseAmount("€ 500", "IN")).toMatchObject({ currency: "INR", lookalike: true });
    expect(parseAmount("¥49,999.00", "ID")).toBeNull();
    expect(parseAmount("€500")).toBeNull();
    expect(parseAmount("₹500", "IN")).toEqual({ value: "500", currency: "INR" });
    // a real read where the ₹ came out as ¥ (best_int); the fast model reads this receipt's amount line cleanly
    const ind = parseReceipt(fx("upi-receipt-yen.ocr.json"), "IN");
    expect(ind.amount?.value).toBe("49999.00");
    expect(ind.amount?.lookalike).toBe(true);
    expect(ind.amount?.conf).toBeLessThanOrEqual(30);
    expect(ind.currency?.lookalike).toBe(true);
    const idn = parseReceipt(fx("upi-receipt-yen.ocr.json"), "ID");
    expect(idn.amount).toBeNull();
    // the shipped model (tessdata_fast) reads the same amount with no doubt about the sign
    expect(parseReceipt(fx("upi-receipt.ocr.json"), "IN").amount).toMatchObject({ value: "49999.00" });
    expect(parseReceipt(fx("upi-receipt.ocr.json"), "IN").amount?.lookalike).toBeUndefined();
  });
});
