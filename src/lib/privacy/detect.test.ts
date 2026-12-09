import { describe, expect, it } from "vitest";
import { adversarialBound, timeMs } from "@/lib/testing/timing";
import { detect, assertNoRawIdentifiers } from "./detect";
import { tokenize, detokenize } from "./tokenize";
import { roundTripOf } from "./testing";

const kinds = (t: string) => detect(t).map((d) => `${d.kind}:${d.normalized}`);

describe("P1 normalization and separators", () => {
  const forms = [
    "1234  5678 9012",
    "9876\u00A0543\u00A0210",
    "9876\u202F543\u202F210",
    "(0812) 3456-7890",
    "1234/5678/9012",
    "1234_5678_9012",
    "1234,5678,9012",
    "९८७६५४३२१०", // Devanagari
    "٩٨٧٦٥٤٣٢١٠", // Arabic-Indic
    "９８７６５４３２１０", // fullwidth
    "𝟗𝟖𝟕𝟔𝟓𝟒𝟑𝟐𝟏𝟎", // mathematical digits
    "1234\u200B5678\u200B9012",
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
    const lit = tokenize("[NAME-1] [ACC-7\u200B]", { names: [] });
    expect(detokenize(lit.text, lit.map)).toBe("[NAME-1] [ACC-7\u200B]");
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
    expect(a.text).toBe("UTR [REF-1]");
    expect(b.text).toBe("sent to [REF-1] earlier");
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
    expect(kinds("UTR 919876543210")).toEqual(["REF:919876543210"]);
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
    ["nbsp digits", "1\u00A0".repeat(100_000)],
    ["unicode digits", "९ ".repeat(100_000)],
    ["parens", "(1)".repeat(66_000)],
    ["date soup", "12.11.2026 ".repeat(18_000)],
    ["currency soup", "Rp 1.000 ".repeat(22_000)],
    ["lookbehind", "1.".repeat(100_000) + "2026"],
  ])("%s stays within 50x the time of benign input of the same length", (_n, input) => {
    const run = (s: string) => () => {
      const r = tokenize(s, { names: ["Meera Iyer"] });
      try {
        assertNoRawIdentifiers(r.text);
      } catch {
        // only timing matters
      }
    };
    const bound = adversarialBound(run("lorem ipsum ".repeat(Math.ceil(input.length / 12)).slice(0, input.length)));
    expect(timeMs(run(input))).toBeLessThan(bound);
  });
});

const roundTrip = (t: string, names: string[] = []) => {
  const r = tokenize(t, { names });
  expect(() => assertNoRawIdentifiers(r.text), `guard(tokenize(${JSON.stringify(t)}))`).not.toThrow();
  expect(detokenize(r.text, r.map)).toBe(t);
  return r.text;
};

describe("C1 WhatsApp timestamps and clock times", () => {
  it.each([
    "12/11/26, 9:38 pm - Meera: hi",
    "[12/11/26, 9:38:05 PM] Meera: hi",
    "12/11/2026, 9:38\u202Fpm - Meera: hi",
    "free at 5:30, 6:45, 7:15",
    "meet 21:30 or 9.05 am",
  ])("%j is left alone and passes the guard raw", (t) => {
    expect(() => assertNoRawIdentifiers(t)).not.toThrow();
    const out = roundTrip(t, ["Meera"]);
    expect(out).toBe(t.replace("Meera", "[NAME-1]"));
  });
  it("an invalid clock time is not exempt", () => {
    expect(() => assertNoRawIdentifiers("code 99:99, 88:77, 66:55")).toThrow();
  });
});

describe("C2 line breaks", () => {
  it("a run or date lookaround never crosses a line break", () => {
    expect(roundTrip("12.11.2026 09.30\n12.11.2026 09.31 - Meera", ["Meera"])).toBe(
      "12.11.2026 09.30\n12.11.2026 09.31 - [NAME-1]",
    );
    expect(roundTrip("OTP 482915\n20/11/2026, 21:38")).toBe("OTP [OTP-1]\n20/11/2026, 21:38");
    for (const br of ["\r\n", "\u2028", "\u2029", "\u0085"]) {
      // each side is a short run on its own; only the fail-closed window rule joins them
      expect(roundTrip("a/c 12345" + br + "67890")).toBe("a/c [ACC-1]");
      expect(detect("12345" + br + "67890").every((d) => d.kind === "ACC")).toBe(true);
    }
  });
  it("the guard still counts across line breaks (fail closed) and tokenize satisfies it", () => {
    expect(() => assertNoRawIdentifiers("12345\n67890")).toThrow();
    expect(roundTrip("x 12345\n67890 y")).toBe("x [ACC-1] y");
  });
});

describe("I-a currency fails closed", () => {
  it.each(["Rp 1.234.567.890.123", "₹12,34,56,78,90,12,345", "Rs 023.184.756.2"])("%s is tokenized", (c) => {
    const out = roundTrip(`paid ${c} ok`);
    expect(out).toMatch(/\[ACC-1\]/);
    expect(() => assertNoRawIdentifiers(`paid ${c} ok`)).toThrow();
  });
  it("an amount cannot split an identifier", () => {
    const out = roundTrip("98765 Rp 1.000 43210");
    expect(out).not.toContain("98765");
    expect(out).not.toContain("43210");
    expect(() => assertNoRawIdentifiers("98765 Rp 1.000 43210")).toThrow();
  });
  it("decimals must be exactly two digits", () => {
    expect(() => assertNoRawIdentifiers("Rp 1.000.000,5")).not.toThrow();
    roundTrip("Rp 1.000.000,50 and Rs 1,50,000.75");
  });
});

describe("security: reset characters and compatibility digits", () => {
  it.each([
    "98765\u0000\u115F43210",
    "98765\u3164\u180E43210",
    "98765\u200E43210",
    "98765\u202A43210\u202C",
    "98765\u2066\u206743210",
    "98765\uFE0F43210",
  ])("%j is one number", (t) => {
    expect(() => assertNoRawIdentifiers(t)).toThrow();
    const out = roundTrip(`a/c ${t} end`);
    expect(out).toMatch(/^a\/c \[ACC-1\][^\w[\]]* end$/);
  });
  it("circled and superscript digits are counted", () => {
    for (const t of ["⑩⑩⑩⑩⑩", "⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳", "¹²³⁴⁵⁶⁷⁸⁹⁰", "⒑⒒"]) {
      expect(() => assertNoRawIdentifiers(`x ${t} y`), t).toThrow();
      const out = roundTrip(`x ${t} y`);
      expect(out).toMatch(/\[ACC-\d\]/);
    }
  });
});

describe("perf: astral digits", () => {
  it("100k astral digits stay within 50x the time of benign input of the same length", () => {
    const bound = adversarialBound(() => void tokenize("a ".repeat(100_000), { names: [] }));
    expect(timeMs(() => void tokenize("\u{1D7FF} ".repeat(100_000), { names: [] }))).toBeLessThan(bound);
  });
});

function mulberry(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("property: guard(tokenize(x)) never throws for chat-like text", () => {
  it("holds for 2000 random messages", () => {
    const rnd = mulberry(7);
    const int = (n: number) => Math.floor(rnd() * n);
    const pick = <T,>(a: T[]) => a[int(a.length)];
    const dg = (n: number) => Array.from({ length: n }, () => int(10)).join("");
    const seps = ["", " ", "-", ".", "  ", "/", "(", ")", ", ", "\u00A0", "\u202F", "\u200E", "_", "\u3164", ": ", "\n", "\r\n"];
    const num = (n: number) => {
      let out = "";
      for (let left = n; left > 0; ) {
        const g = Math.min(left, 1 + int(5));
        out += (out ? pick(seps) : "") + dg(g);
        left -= g;
      }
      return out;
    };
    const uni = (s: string) =>
      s.replace(/[0-9]/g, (d) => pick([d, String.fromCodePoint(0x966 + Number(d)), String.fromCodePoint(0xff10 + Number(d)), String.fromCodePoint(0x1d7ce + Number(d))]));
    const pieces: Array<() => string> = [
      () => `${1 + int(28)}/${1 + int(12)}/${pick(["26", "2026"])}, ${1 + int(12)}:${pick(["05", "38", "59"])}${pick(["", ":07"])} ${pick(["am", "pm", "PM", "\u202Fpm"])}`,
      () => `[${1 + int(28)}.${1 + int(12)}.2026 ${int(24)}.${pick(["01", "30", "59"])}]`,
      () => `${int(24)}:${pick(["10", "45"])}, ${int(24)}:${pick(["00", "15"])}`,
      () => pick(["Rp ", "Rs. ", "₹", "INR ", "IDR "]) + pick(["150.000", "2.500.000", "1,49,999", "12,500,000.50", "1.234.567.890.123", "99,999", "1,2"]),
      () => pick(["+91 ", "+62 ", "0812-", "", "(0812) "]) + num(8 + int(5)),
      () => pick(["a/c ", "Rek. ", "UPI Ref No: ", "NIK ", "UTR ", ""]) + uni(num(9 + int(10))),
      () => pick(["x@ybl", "user@123", "a.b@okaxis", "m@my-bank.com", "HDFC0001234", "sbin0abc123"]),
      () => pick(["Meera", "Meera Iyer", "Rathore", "hello", "OTP", "ok thanks", "pay now", "-", "...", "1", "12", "482915", "see you"]),
      () => pick(["kode", "PIN", "Aadhaar 4821 XXXX 9034", "xxxx xxxx 9034", "ABCDE1234F", "Inspector Rathore", "Pak Budi", "Mr. Sharma", "[OTP-1]", "[AADHAAR-2]"]),
      () => pick(["\n", " ", ", ", " - ", "\r\n", "\u2028", ": "]),
      () => pick(["\u200B", "\u0000", "\u115F", "\u180E", "\uFE0F", "⑩", "¹²"]),
      () => pick(["[ACC-1]", "[NAME-12]", "[PH-3\u200B]", "[UPI-123456789]"]),
    ];
    for (let i = 0; i < 2000; i++) {
      const parts = Array.from({ length: 1 + int(8) }, () => pick(pieces)());
      const text = parts.join(pick([" ", "", "\n", " | "]));
      const r = tokenize(text, { names: ["Meera Iyer", "Rathore Singh"] });
      expect(() => assertNoRawIdentifiers(r.text), `case ${i}: ${JSON.stringify(text)}`).not.toThrow();
      expect(detokenize(r.text, r.map), `round trip ${i}`).toBe(roundTripOf(text, r));
    }
  });
});

describe("L-N6 (gate 2): invisible format marks inside a handle are read through, not as a break", () => {
  const marks = ["\u200E", "\u200B", "\u200D", "\u2060", "\uFEFF", "\u200E\u200F", "\uFE0F"];
  const handles = (m: string) => [`scammer${m}@ybl`, `scammer@${m}ybl`, `sca${m}mmer@ybl`, `a${m}@b`, `x${m}@${m}y.com`];

  it("the detector finds the handle with the mark inside it (normalized without the mark)", () => {
    for (const m of marks)
      for (const h of handles(m)) {
        const d = detect(`pay to ${h} now`).filter((x) => x.kind === "UPI" || x.kind === "EMAIL");
        expect(d, JSON.stringify(h)).toHaveLength(1);
        expect(d[0].raw.includes("@")).toBe(true);
        expect(d[0].normalized).toBe(h.replace(/[\u200B-\u200F\u2060\uFEFF\uFE0F]/g, "").toLowerCase());
      }
  });

  it("the guard refuses the handle with the mark inside it", () => {
    for (const m of marks) for (const h of handles(m)) expect(() => assertNoRawIdentifiers(`pay to ${h} now`), JSON.stringify(h)).toThrow(/handle/);
  });

  it("tokenized, the text passes the guard and comes back exactly", () => {
    for (const m of marks)
      for (const h of handles(m)) {
        const src = `pay to ${h} now`;
        const { text, map } = tokenize(src, { names: [] });
        expect(() => assertNoRawIdentifiers(text)).not.toThrow();
        expect(detokenize(text, map)).toBe(src);
      }
  });

  it("fix round 1: 5,000 marks (any run length) read the same in the detector and the guard", () => {
    const run = "\u200B".repeat(5000);
    for (const src of [`a${run}@b`, `a@${run}b`, `pay ${run}a${run}@${run}b${run} now`, `x@y${run}.${run}com`]) {
      const d = detect(src).filter((x) => x.kind === "UPI" || x.kind === "EMAIL");
      expect(d, `${src.length} chars`).toHaveLength(1);
      expect(d[0].normalized).toBe(src.replace(/\u200B/g, "").match(/[a-z]+@[a-z.]+/)![0]);
      expect(() => assertNoRawIdentifiers(src)).toThrow(/handle/);
      const { text, map } = tokenize(src, { names: [] });
      expect(() => assertNoRawIdentifiers(text)).not.toThrow();
      expect(detokenize(text, map)).toBe(src);
    }
  });

  it("a real space still ends a handle, and a lone @ next to a mark is no handle", () => {
    expect(detect("me @ ybl").filter((x) => x.kind === "UPI")).toEqual([]);
    expect(() => assertNoRawIdentifiers("me @ ybl")).not.toThrow();
    expect(() => assertNoRawIdentifiers("\u200E@\u200E")).not.toThrow();
    expect(detect("\u200E@\u200E")).toEqual([]);
  });
});
