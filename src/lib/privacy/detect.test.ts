import { describe, expect, it } from "vitest";
import { detect, assertNoRawIdentifiers } from "./detect";
import { tokenize, detokenize } from "./tokenize";

const kinds = (t: string) => detect(t).map((d) => `${d.kind}:${d.normalized}`);

describe("P1 normalization and separators", () => {
  const forms = [
    "1234  5678 9012",
    "9876 543 210",
    "9876 543 210",
    "(0812) 3456-7890",
    "1234/5678/9012",
    "1234_5678_9012",
    "1234,5678,9012",
    "९८७६५४३२१०", // Devanagari
    "٩٨٧٦٥٤٣٢١٠", // Arabic-Indic
    "９８７６５４３２１０", // fullwidth
    "𝟗𝟖𝟕𝟔𝟓𝟒𝟑𝟐𝟏𝟎", // mathematical digits
    "1234​5678​9012",
  ];
  it.each(forms)("detects, tokenizes and guards %j", (f) => {
    const text = `send to ${f} today`;
    expect(detect(text).length).toBe(1);
    expect(() => assertNoRawIdentifiers(text)).toThrow();
    const r = tokenize(text, { names: [] });
    expect(r.text).toMatch(/^send to \(?\[(ACC|PH)-1\] today$/);
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    expect(detokenize(r.text, r.map)).toBe(text);
  });

  it("normalized value is ASCII digits", () => {
    expect(kinds("a/c ९८७६५४३२१०1")[0]).toBe("ACC:98765432101");
  });
});

describe("P2 stricter guard", () => {
  it("throws on 9+ digits across punctuation with no letters in between", () => {
    expect(() => assertNoRawIdentifiers("123:456;789")).toThrow();
    expect(() => assertNoRawIdentifiers("x 12 / 34 | 56 # 78 90 y")).toThrow();
  });
  it("does not trip on a letter-interrupted or short digit stream", () => {
    expect(() => assertNoRawIdentifiers("12345 and 6789, [ACC-1] 1234 5678")).not.toThrow();
  });
  it("token digits do not count towards a neighbouring window", () => {
    expect(() => assertNoRawIdentifiers("[ACC-1] 12345678")).not.toThrow();
    expect(() => assertNoRawIdentifiers("[ACC-1]123456789")).toThrow();
  });
});

describe("P3 IFSC", () => {
  it("is case-insensitive, normalized to uppercase, and guarded", () => {
    const d = detect("ifsc hdfc0001234 ok");
    expect(d[0]).toMatchObject({ kind: "IFSC", raw: "hdfc0001234", normalized: "HDFC0001234" });
    expect(() => assertNoRawIdentifiers("code HDFC0001234")).toThrow();
    expect(() => assertNoRawIdentifiers("code hdfc0001234")).toThrow();
    expect(tokenize("HDFC0001234 and hdfc0001234", { names: [] }).text).toBe("[IFSC-1] and [IFSC-1]");
  });
});

describe("P4 token injection", () => {
  it("a literal token in the input is preserved, not replaced by a real value", () => {
    const r = tokenize("send to [ACC-1] and pay 1234567890", { names: [] });
    expect(r.map.get("[ACC-1]")?.value).toBe("1234567890");
    expect(detokenize(r.text, r.map)).toBe("send to [ACC-1] and pay 1234567890");
    // the model-visible text does not contain a forgeable token for the literal
    expect(r.text.startsWith("send to [ACC-1]")).toBe(false);
  });
  it("detokenize only touches tokens of this map and keeps unknown ones", () => {
    const r = tokenize("pay 1234567890", { names: [] });
    expect(detokenize("[ACC-1] [ACC-2] [NAME-1]", r.map)).toBe("1234567890 [ACC-2] [NAME-1]");
    const lit = tokenize("[NAME-1] [ACC-7​]", { names: [] });
    expect(detokenize(lit.text, lit.map)).toBe("[NAME-1] [ACC-7​]");
  });
  it("a digit string hidden inside token shape is still tokenized and guarded", () => {
    const r = tokenize("[ACC-123456789]", { names: [] });
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    expect(() => assertNoRawIdentifiers("[ACC-123456789]")).toThrow();
  });
});

describe("P5 handles", () => {
  it.each(["x@ybl", "user@123", "a@b", "x@y", "a@my-bank.com", "ab@okaxis"])("%s: detect and guard agree", (h) => {
    const text = `pay ${h} now`;
    expect(detect(text).length).toBe(1);
    expect(() => assertNoRawIdentifiers(text)).toThrow();
    const r = tokenize(text, { names: [] });
    expect(r.text).toMatch(/^pay \[(UPI|EMAIL)-1\] now$/);
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
  });
  it("hyphenated domains are captured whole", () => {
    expect(detect("a@my-bank.com.")[0].raw).toBe("a@my-bank.com");
    expect(detect("a@my-bank.com.")[0].kind).toBe("EMAIL");
  });
  it("fullwidth at-sign is normalized", () => {
    expect(detect("pay x＠ybl")).toHaveLength(1);
  });
});

describe("I1 token keyed by value", () => {
  it("same 12 digits get one token whether or not labelled UTR", () => {
    const a = tokenize("UTR 412345678901", { names: [] });
    const b = tokenize("sent to 412345678901 earlier", { names: [], existing: a.map });
    expect(a.text).toBe("UTR [UTR-1]");
    expect(b.text).toBe("sent to [UTR-1] earlier");
    expect(b.map.size).toBe(1);
  });
  it("phone with and without plus shares a token", () => {
    const a = tokenize("+91 98765 43210", { names: [] });
    expect(tokenize("919876543210", { names: [], existing: a.map }).text).toBe("[PH-1]");
  });
});

describe("I2 Indian mobiles", () => {
  it("10 digits starting 6-9 are PH unless an account keyword is near", () => {
    expect(kinds("call 9876543210")).toEqual(["PH:9876543210"]);
    expect(kinds("9876 543 210")).toEqual(["PH:9876543210"]);
    expect(kinds("a/c 9876543210")).toEqual(["ACC:9876543210"]);
    expect(kinds("Account no 9876543210")).toEqual(["ACC:9876543210"]);
    expect(kinds("rekening 9876543210")).toEqual(["ACC:9876543210"]);
    expect(kinds("1234567890")).toEqual(["ACC:1234567890"]);
  });
  it("12 digits starting 91[6-9] without UTR keyword are PH", () => {
    expect(kinds("919876543210")).toEqual(["PH:919876543210"]);
    expect(kinds("UTR 919876543210")).toEqual(["UTR:919876543210"]);
    expect(kinds("912345678901")).toEqual(["ACC:912345678901"]);
  });
});

describe("I3 dates and times", () => {
  it.each([
    "12.11.2026 09.30",
    "12/11/2026",
    "12-11-2026 21:38:05",
    "2026-11-12",
    "20/11/2026, 21:38",
    "1.1.2026",
  ])("%s stays raw and does not trip the guard", (d) => {
    const text = `on ${d} we spoke`;
    expect(detect(text)).toEqual([]);
    expect(tokenize(text, { names: [] }).text).toBe(text);
    expect(() => assertNoRawIdentifiers(text)).not.toThrow();
  });
  it("an account that looks like a date without separators is still tokenized", () => {
    expect(tokenize("acct 1211202609301", { names: [] }).text).toBe("acct [ACC-1]");
    expect(() => assertNoRawIdentifiers("1211202609301")).toThrow();
  });
  it("a date glued to more digits is not exempt", () => {
    expect(detect("5 12.11.2026").length).toBe(1);
    expect(detect("12.11.2026 1234").length).toBe(1);
  });
  it("invalid dates are not exempt", () => {
    expect(detect("45.13.2026 09.30 11").length).toBe(1);
  });
});

describe("I4 currency amounts", () => {
  it.each(["Rp 150.000.000", "Rp150.000.000", "IDR 2.500.000.000", "Rs. 1,50,000", "₹1,49,999", "INR 12,500,000.50", "Rs 99,999"])(
    "%s is left raw",
    (c) => {
      const text = `total ${c} paid`;
      expect(detect(text)).toEqual([]);
      expect(() => assertNoRawIdentifiers(text)).not.toThrow();
    },
  );
  it("a bare long number is not exempt", () => {
    expect(detect("total 2.500.000.000 paid").length).toBe(1);
    expect(detect("corp 1.500.000.000 x").length).toBe(1);
  });
  it("an account right after an amount is still caught", () => {
    expect(tokenize("Rp 2.500.000 ke 0231847562", { names: [] }).text).toBe("Rp 2.500.000 ke [ACC-1]");
  });
});

describe("pathological separator inputs stay fast", () => {
  it.each([
    ["double separators", "1  ".repeat(70_000)],
    ["mixed separators", "1 - ".repeat(50_000)],
    ["nbsp digits", "1 ".repeat(100_000)],
    ["unicode digits", "९ ".repeat(100_000)],
    ["parens", "(1)".repeat(66_000)],
    ["date soup", "12.11.2026 ".repeat(18_000)],
    ["currency soup", "Rp 1.000 ".repeat(22_000)],
    ["lookbehind", "1.".repeat(100_000) + "2026"],
  ])("%s under 200 ms", (_n, input) => {
    const t0 = performance.now();
    const r = tokenize(input, { names: ["Meera Iyer"] });
    try {
      assertNoRawIdentifiers(r.text);
    } catch {
      // only timing matters
    }
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
