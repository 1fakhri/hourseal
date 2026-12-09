// F1: one-time codes, Aadhaar (incl. masked), PAN and titled names are hidden before anything leaves the device,
// and the guard refuses OTP-, Aadhaar- and PAN-shaped raw strings. tokenize() output always passes the guard.
import { describe, expect, it } from "vitest";
import { adversarialBound, timeMs } from "@/lib/testing/timing";
import { assertNoRawIdentifiers, detect } from "./detect";
import { detokenize, tokenize } from "./tokenize";
import { roundTripOf } from "./testing";

const kinds = (t: string, names: string[] = []) => detect(t, { names }).map((d) => `${d.kind}:${d.raw}`);
const tok = (t: string, names: string[] = []) => {
  const r = tokenize(t, { names });
  expect(() => assertNoRawIdentifiers(r.text), `guard(tokenize(${JSON.stringify(t)}))`).not.toThrow();
  expect(detokenize(r.text, r.map)).toBe(t);
  return r.text;
};

describe("OTP: 4-8 digits within ~40 characters of OTP / code / kode / PIN / verification", () => {
  it.each([
    ["Kode OTP-nya 482915", "Kode OTP-nya [OTP-1]"],
    ["OTP 482915", "OTP [OTP-1]"],
    ["your verification code is 4829.", "your verification code is [OTP-1]."],
    ["kode 123456", "kode [OTP-1]"],
    ["PIN: 9034", "PIN: [OTP-1]"],
    ["482915 is your OTP", "[OTP-1] is your OTP"],
    ["Use code 4821 9034 to log in", "Use code [OTP-1] to log in"],
    ["code: 12345678", "code: [OTP-1]"],
    ["masukkan kode verifikasi 774411 sekarang", "masukkan kode verifikasi [OTP-1] sekarang"],
  ])("%j -> %j", (input, out) => {
    expect(tok(input)).toBe(out);
    expect(() => assertNoRawIdentifiers(input)).toThrow();
  });

  it("is not a code without a keyword nearby, and amounts, dates, times and years stay", () => {
    for (const t of [
      "I paid 482915 already", // no keyword
      "OTP sent. ".padEnd(60, ".") + " 4829", // keyword too far away (over 40 characters)
      "the code expires on 20/11/2026",
      "kode berlaku sampai 20-11-2026 21:38",
      "verification fee Rs 5000",
      "verification fee 5000 rupees",
      "pay ₹2,40,000 for verification",
      "Rp 2.500.000 biaya verifikasi",
      "verification call at 21:38",
      "verification on 20 November 2026",
      "OTP 123", // 3 digits
      "code 123456789", // 9 digits: an account, not a code
    ]) {
      expect(detect(t).filter((d) => d.kind === "OTP"), t).toEqual([]);
    }
    // 9 digits near "code" is an account number, tokenized as such
    expect(tok("code 123456789")).toBe("code [ACC-1]");
  });

  it("never tokenizes a message id in the AI chat format", () => {
    const chat = "m1233 | 2026-11-20 21:38 +05:30 | [NAME-1]: send the code\nm1234 | 2026-11-20 21:39 +05:30 | [NAME-2]: ok";
    expect(detect(chat).filter((d) => d.kind === "OTP")).toEqual([]);
  });

  it("the same code shares one token", () => {
    expect(tok("OTP 482915. Again: OTP 482915")).toBe("OTP [OTP-1]. Again: OTP [OTP-1]");
  });
});

describe("AADHAAR: 12 digits in 4-4-4, including X-masked groups", () => {
  it.each([
    ["Your Aadhaar 4821 XXXX 9034 is linked", "Your Aadhaar [AADHAAR-1] is linked"],
    ["aadhaar xxxx xxxx 9034", "aadhaar [AADHAAR-1]"],
    ["ID 4821-XXXX-9034 ok", "ID [AADHAAR-1] ok"],
    ["ID 4821XXXX9034 ok", "ID [AADHAAR-1] ok"],
    ["Aadhaar 4821 5678 9034", "Aadhaar [AADHAAR-1]"],
    ["Aadhaar no. 482156789034", "Aadhaar no. [AADHAAR-1]"],
    ["UIDAI 4821 **** 9034", "UIDAI [AADHAAR-1]"],
  ])("%j -> %j", (input, out) => {
    expect(tok(input)).toBe(out);
    expect(() => assertNoRawIdentifiers(input)).toThrow();
  });

  it("a fully masked group set carries nothing and stays; a 4-4-4 account without the keyword stays an account", () => {
    expect(kinds("XXXX XXXX XXXX")).toEqual([]);
    expect(kinds("a/c 1234 5678 9012")).toEqual(["ACC:1234 5678 9012"]);
  });
});

describe("PAN: five letters, four digits, a letter", () => {
  it.each([
    ["PAN ABCDE1234F please", "PAN [PAN-1] please"],
    ["pan abcde1234f", "pan [PAN-1]"],
    ["(BNZPM2501F)", "([PAN-1])"],
  ])("%j -> %j", (input, out) => {
    expect(tok(input)).toBe(out);
    expect(() => assertNoRawIdentifiers(input)).toThrow();
  });
  it("other shapes stay", () => {
    expect(kinds("ABCD1234F ABCDE12345 ABCDEF1234G")).toEqual([]);
    expect(() => assertNoRawIdentifiers("ABCD1234F")).not.toThrow();
  });
});

describe("NAME: a title followed by 1-3 capitalized words", () => {
  it.each([
    ["this is Inspector Rathore from Mumbai Cyber Cell", "this is Inspector [NAME-1] from Mumbai Cyber Cell"],
    ["Pak Budi minta transfer", "Pak [NAME-1] minta transfer"],
    ["Ibu Sari Dewi Lestari dan", "Ibu [NAME-1] dan"],
    ["Mr Sharma said", "Mr [NAME-1] said"],
    ["Mr. Sharma said", "Mr. [NAME-1] said"],
    ["CBI Officer Vikram Singh here", "CBI Officer [NAME-1] here"],
    ["Sub-Inspector Rao called", "Sub-Inspector [NAME-1] called"],
    ["Dr Anand, Smt Kavita and Shri Mohan", "Dr [NAME-1], Smt [NAME-2] and Shri [NAME-3]"],
    ["Baik Bu, mohon Mbak Rina transfer", "Baik Bu, mohon Mbak [NAME-1] transfer"],
  ])("%j -> %j", (input, out) => {
    expect(tok(input)).toBe(out);
  });

  it("needs a capitalized (or all-capitals) name after the title, so plain words stay", () => {
    expect(tok("MR SHARMA")).toBe("MR [NAME-1]");
    expect(tok("Inspector RATHORE")).toBe("Inspector [NAME-1]");
    for (const t of ["inspector rathore", "the officer said", "ibu saya", "pak, tolong", "Mr sharma", "Bu, mohon", "selesai Bu. Mohon transfer"]) {
      expect(kinds(t).filter((k) => k.startsWith("NAME")), t).toEqual([]);
    }
  });

  it("a sender's name keeps its sender token", () => {
    expect(tok("Inspector Rathore here", ["Rathore Singh"])).toBe("Inspector [NAME-1] here");
    expect(tokenize("Inspector Rathore here", { names: ["Rathore Singh"] }).map.get("[NAME-1]")?.value).toBe("Rathore");
  });
});

describe("guard by construction with the new kinds", () => {
  it("neighbouring tokens cannot bring a code within reach of its keyword unseen", () => {
    // a long name between "code" and the digits shrinks to a token: the guard sees them close together
    const names = ["Venkataraghavan Subramaniam Iyer"];
    const t = "code Venkataraghavan Subramaniam Iyer 4829";
    const out = tok(t, names);
    expect(out).not.toContain("4829");
  });

  it("holds for 3000 random messages mixing codes, ID numbers, PANs and titled names", () => {
    let a = 20261130;
    const rnd = () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const int = (n: number) => Math.floor(rnd() * n);
    const pick = <T,>(xs: T[]) => xs[int(xs.length)];
    const dg = (n: number) => Array.from({ length: n }, () => int(10)).join("");
    const pieces: Array<() => string> = [
      () => pick(["OTP", "otp", "code", "Kode", "PIN", "verification", "verifikasi", "kode OTP-nya", "your code is"]),
      () => dg(4 + int(5)),
      () => dg(2) + pick([" ", "-", ""]) + dg(2 + int(4)),
      () => `${dg(4)}${pick([" ", "-", ""])}${pick(["XXXX", "xxxx", "****", dg(4)])}${pick([" ", "-", ""])}${dg(4)}`,
      () => pick(["Aadhaar", "aadhar", "UIDAI", "PAN", "pan"]),
      () => pick(["ABCDE", "bnzpm", "QWERT"]) + dg(4) + pick(["F", "z", "Q"]),
      () => pick(["Inspector", "Pak", "Ibu", "Mr.", "Mr", "Sub-Inspector", "CBI Officer", "Bu", "Dr"]) + " " + pick(["Rathore", "Budi Santoso", "Sari", "Sharma", "Venkataraghavan Subramaniam Iyer", "rao", "Meera"]),
      () => pick(["Rp 2.500.000", "₹50,000", "20/11/2026", "21:38", "20 November 2026", "2026-11-20 21:38", "Rs 5000"]),
      () => pick(["a/c ", "Rek. ", ""]) + dg(9 + int(8)),
      () => pick(["x@ybl", "HDFC0001234", "[OTP-1]", "[AADHAAR-12]", "[PAN-3\u200B]", "[NAME-1234567]"]),
      () => pick([" ", "\n", ", ", ": ", ". ", "-", "", "  "]),
      () => pick(["please send", "the", "is", "ok", "sekarang", "m1234 | "]),
    ];
    for (let i = 0; i < 3000; i++) {
      const text = Array.from({ length: 2 + int(10) }, () => pick(pieces)()).join(pick([" ", "", "\n", " | "]));
      const r = tokenize(text, { names: ["Meera Iyer", "Venkataraghavan Subramaniam Iyer"] });
      expect(() => assertNoRawIdentifiers(r.text), `case ${i}: ${JSON.stringify(text)}`).not.toThrow();
      expect(detokenize(r.text, r.map), `round trip ${i}`).toBe(roundTripOf(text, r));
    }
  });
});

describe("ReDoS safety of the new rules (ratio bound)", () => {
  it.each([
    ["code soup", "code 1234 ".repeat(20_000)],
    ["keyword soup", "OTP ".repeat(50_000)],
    ["digit pairs", "12 ".repeat(66_000) + "code"],
    ["masks", "XXXX ".repeat(40_000)],
    ["mask digits", "1234 XXXX ".repeat(20_000)],
    ["pan-like", "ABCDE1234".repeat(20_000)],
    ["titles", "Inspector ".repeat(20_000)],
    ["title names", "Mr Abc Def Ghi Jkl ".repeat(10_000)],
    ["capitalized", "Pak " + "Abc ".repeat(50_000)],
    ["titles any case (p4)", "Pak ".repeat(7_500) + "pAK ".repeat(7_500)],
    ["code runs (p4)", "code 1-".repeat(4_300)],
    ["dotted codes", "OTP 1.2.3.4.5,6,7 ".repeat(5_000)],
    ["all caps names", "INSPECTOR " + "ABC-DEF ".repeat(20_000)],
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
