import { describe, expect, it } from "vitest";
import { adversarialBound, timeMs } from "@/lib/testing/timing";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseWhatsAppExport } from "../chat/parse";
import { detect, assertNoRawIdentifiers } from "./detect";
import { tokenize, detokenize, type TokenMap } from "./tokenize";

const fx = (n: string) => readFileSync(path.join(__dirname, "..", "chat", "__fixtures__", n), "utf8");

describe("detect", () => {
  it("classifies kinds with digits-only normalized values", () => {
    const d = detect(
      "UTR: 412345678901 a/c 1234-5678-9012 call +91 98765 43210 or 0812-3456-7890, NIK 3171234567890001, mail x@gmail.com pay ab.c@okaxis ifsc HDFC0001234",
    );
    const by = (k: string) => d.filter((x) => x.kind === k);
    expect(by("REF")[0].normalized).toBe("412345678901");
    expect(by("ACC")[0].normalized).toBe("123456789012");
    expect(by("PH").map((x) => x.normalized)).toEqual(["+919876543210", "081234567890"]);
    expect(by("NIK")[0].normalized).toBe("3171234567890001");
    expect(by("EMAIL")[0].raw).toBe("x@gmail.com");
    expect(by("UPI")[0].raw).toBe("ab.c@okaxis");
    expect(by("IFSC")[0].raw).toBe("HDFC0001234");
  });

  it("a 12-digit number without a UTR keyword is an account", () => {
    expect(detect("send to 412345678901 now")[0].kind).toBe("ACC");
    expect(detect("upi ref no 412345678901")[0].kind).toBe("REF");
    expect(detect("Transaction ID: 412345678901")[0].kind).toBe("REF");
  });

  it("does not treat short numbers or amounts as identifiers; a one-time code is one", () => {
    expect(detect("Rp 12.500.000 and 482915 on 20/11/2026")).toEqual([]);
    expect(detect("Rp 12.500.000 and OTP 482915 on 20/11/2026").map((d) => d.kind)).toEqual(["OTP"]);
  });
});

describe("tokenize", () => {
  it("tokenizes an Indian chat sample", () => {
    const t = "Pay to ramesh.k@okhdfcbank, IFSC SBIN0001234, UTR 412345678901, call +91 98765 43210";
    const r = tokenize(t, { names: [] });
    expect(r.text).toBe("Pay to [UPI-1], IFSC [IFSC-1], UTR [REF-1], call [PH-1]");
    expect(r.map.get("[UPI-1]")?.value).toBe("ramesh.k@okhdfcbank");
  });

  it("tokenizes an Indonesian sample", () => {
    const r = tokenize("Rek. 1234567890, HP 0812-3456-7890, KTP 3171234567890001", { names: [] });
    expect(r.text).toBe("Rek. [ACC-1], HP [PH-1], KTP [NIK-1]");
  });

  it("same value same token across messages and calls", () => {
    const a = tokenize("acct 1234 5678 9012", { names: [] });
    const b = tokenize("again 1234-5678-9012 and 999999999", { names: [], existing: a.map });
    expect(b.text).toBe("again [ACC-1] and [ACC-2]");
    expect(b.map).toBe(a.map);
    expect(tokenize("x 1234.5678.9012 y 1234567890123 ", { names: [] }).text).toBe("x [ACC-1] y [ACC-2] ");
  });

  it("names from chat senders become [NAME-n]", () => {
    const r = tokenize("Hello Meera, this is inspector Rathore. meera Iyer replied; Meerakshi did not.", {
      names: ["Meera Iyer", "Rathore Singh"],
    });
    // without the input's names and senders (links), a first name is never linked to a full name (commit review)
    expect(r.text).toBe("Hello [NAME-1], this is inspector [NAME-2]. [NAME-3] replied; Meerakshi did not.");
    // first-name < 3 letters is not used alone
    expect(tokenize("Al went", { names: ["Al Pacino"] }).text).toBe("Al went");
  });

  it("an e-mail is not a UPI id, and names inside handles stay inside the handle token", () => {
    const r = tokenize("mail meera@gmail.com or meera@ybl", { names: ["Meera"] });
    expect(r.text).toBe("mail [EMAIL-1] or [UPI-1]");
  });

  it("detokenize round-trips", () => {
    const t = "Meera Iyer paid 1234 5678 9012 to a.b@ybl (HDFC0001234) ref 412345678901, +62 812 3456 7890";
    const r = tokenize(t, { names: ["Meera Iyer"] });
    expect(r.text).not.toBe(t);
    expect(detokenize(r.text, r.map)).toBe(t);
  });

  it("spans point into the original text", () => {
    const t = "a 1234567890 b";
    const r = tokenize(t, { names: [] });
    expect(r.spans).toEqual([{ kind: "ACC", token: "[ACC-1]", start: 2, end: 12, raw: "1234567890" }]);
  });

  it("never leaks a fixture identifier", () => {
    for (const f of ["android-in.txt", "android-id.txt", "ios-in.txt", "ios-12h.txt"]) {
      const parsed = parseWhatsAppExport(fx(f), { tz: "Asia/Kolkata" });
      const map: TokenMap = new Map();
      let any = 0;
      for (const m of parsed.messages) {
        const r = tokenize(m.text, { names: parsed.senders, existing: map });
        expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
        any += r.spans.length;
      }
      expect(any).toBeGreaterThan(0);
    }
  });
});

describe("assertNoRawIdentifiers", () => {
  it("throws on a leftover account, with a non-revealing message", () => {
    let msg = "";
    try {
      assertNoRawIdentifiers("transfer to 1234-5678-901 please");
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).not.toBe("");
    expect(msg).not.toMatch(/\d{4}/);
    expect(() => assertNoRawIdentifiers("a/c 1234 5678 9012")).toThrow();
    expect(() => assertNoRawIdentifiers("dots 1.2.3.4.5.6.7.8.9")).toThrow();
    expect(() => assertNoRawIdentifiers("pay x@y")).toThrow();
  });

  it("accepts tokens and short numbers", () => {
    expect(() => assertNoRawIdentifiers("[ACC-1] [UPI-12] [NIK-3] [OTP-1] [AADHAAR-2] [PAN-1] OTP [OTP-1] @bob Rp 12.500.000 and then, a good while later in the same message, 482915")).not.toThrow();
  });
  it("refuses a raw one-time code, Aadhaar or PAN", () => {
    expect(() => assertNoRawIdentifiers("OTP 482915")).toThrow();
    expect(() => assertNoRawIdentifiers("Aadhaar 4821 XXXX 9034")).toThrow();
    expect(() => assertNoRawIdentifiers("PAN ABCDE1234F")).toThrow();
  });
});

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("property: no digit run of 9+ survives tokenization", () => {
  it("holds for random identifiers in mixed formats", () => {
    const rnd = mulberry32(20261129);
    const int = (n: number) => Math.floor(rnd() * n);
    const pick = <T,>(a: T[]) => a[int(a.length)];
    const digits = (n: number) => Array.from({ length: n }, () => int(10)).join("");
    const seps = ["", " ", "-", ".", "  ", " -", ". ", ", ", "/", "_", ") ", String.fromCharCode(0xa0), String.fromCharCode(0x202f)];
    const grouped = (total: number) => {
      const sep = pick(seps);
      let out = "";
      let left = total;
      while (left > 0) {
        const g = Math.min(left, 1 + int(5));
        out += (out ? sep : "") + digits(g);
        left -= g;
      }
      return out;
    };
    const prefixes = ["a/c ", "A/C no. ", "Rek. ", "Rekening ", "UPI Ref No: ", "UTR ", "Ref: ", "NIK ", "KTP: ", "no hp ", "Call ", "", "to "];
    const wrappers = [
      (x: string) => `Please send it to ${x} today.`,
      (x: string) => `Rp 2.500.000 ke ${x}, OTP 482915, thanks`,
      (x: string) => `${x}`,
      (x: string) => `Hello Meera, (${x}); also ${x}!`,
      (x: string) => `line1\n${x}\nline3`,
    ];
    for (let i = 0; i < 600; i++) {
      const len = 9 + int(10);
      let id: string;
      switch (int(7)) {
        case 0:
          id = "+" + pick(["91", "62"]) + pick(seps) + grouped(10);
          break;
        case 1:
          id = "08" + grouped(8 + int(4));
          break;
        case 2:
          id = grouped(len);
          break;
        case 3:
          id = pick(["x@ybl", "user@123", "a@my-bank.com", "ab.cd@okaxis", "q@y", "me@mail.example.org"]);
          break;
        case 4:
          id = grouped(len).replace(/[0-9]/g, (d) => String.fromCodePoint(0x966 + Number(d)));
          break;
        case 5:
          id = grouped(len).replace(/[0-9]/g, (d) => String.fromCodePoint(0xff10 + Number(d)));
          break;
        default:
          id = grouped(len);
      }
      const text = pick(wrappers)(pick(prefixes) + id);
      const out = tokenize(text, { names: ["Meera Iyer"] }).text;
      expect(() => assertNoRawIdentifiers(out), `input #${i}`).not.toThrow();
    }
  });
});

describe("performance and ReDoS safety", () => {
  it("tokenizes 2 MB of text in linear time (doubling the input stays under 6x)", () => {
    const chunk =
      "Meera Iyer: please pay 1234 5678 9012 or ramesh@okaxis, UTR 412345678901, +91 98765 43210. OK thanks, see you at 10.30 tomorrow.\n";
    const of = (bytes: number) => chunk.repeat(Math.ceil(bytes / chunk.length));
    const run = (text: string) => tokenize(text, { names: ["Meera Iyer", "Ramesh Kumar"] });
    run(of(64 * 1024)); // warm up
    const half = timeMs(() => void run(of(1024 * 1024)));
    let spans = 0;
    const full = timeMs(() => void (spans = run(of(2 * 1024 * 1024)).spans.length));
    expect(spans).toBeGreaterThan(1000);
    expect(full).toBeLessThan(Math.max(6 * half, 1000));
  });

  it.each([
    ["digits", "1".repeat(200_000)],
    ["spaced digits", "1 ".repeat(100_000)],
    ["dashes", "1-".repeat(100_000) + "x"],
    ["at signs", "@".repeat(200_000)],
    ["local part", "a".repeat(200_000)],
    ["handle chain", "a@".repeat(100_000)],
    ["dots", "a.".repeat(100_000) + "@b"],
    ["letters then at", "a".repeat(100_000) + "@" + "b".repeat(100_000)],
    ["name soup", "Meera ".repeat(33_000)],
    ["ifsc-like", "ABCD0".repeat(40_000)],
    ["separators", "- . ".repeat(50_000)],
  ])("pathological input (%s) stays within 50x the time of benign input of the same length", (_n, input) => {
    const run = (s: string) => () => {
      const r = tokenize(s, { names: ["Meera Iyer"] });
      try {
        assertNoRawIdentifiers(r.text);
      } catch {
        // the guard may legitimately throw on odd leftovers; only timing matters here
      }
    };
    const bound = adversarialBound(run("lorem ipsum ".repeat(Math.ceil(input.length / 12)).slice(0, input.length)));
    expect(timeMs(run(input))).toBeLessThan(bound);
  });
});
