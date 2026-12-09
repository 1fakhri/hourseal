// L9: the token shape is defined once (src/lib/privacy/tokens.ts) and every module builds its regexes from it.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { TOKEN_SRC as SCHEMA_TOKEN_SRC, TOKEN_KINDS as SCHEMA_KINDS } from "@/lib/ai/schema";
import { detect } from "./detect";
import { TOKEN_KINDS, TOKEN_SRC } from "./tokens";
import { tokenize } from "./tokenize";

const SRC = join(process.cwd(), "src");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("one token shape", () => {
  it("schema re-exports the privacy module's TOKEN_SRC and kinds", () => {
    expect(SCHEMA_TOKEN_SRC).toBe(TOKEN_SRC);
    expect(SCHEMA_KINDS).toBe(TOKEN_KINDS);
  });

  it("no other module spells out the token kinds or the token pattern", () => {
    const offenders = files(SRC)
      .filter((f) => !f.endsWith(join("privacy", "tokens.ts")))
      .filter((f) => {
        const s = readFileSync(f, "utf8");
        // a hand-written alternation of kinds, or a hand-written [KIND-digits] pattern
        return /UPI\|IFSC|IFSC\|ACC|\["UPI", "IFSC"|\\\[\(\?:UPI|\\\[\[A-Za-z\]\{2,8\}-\\d\+\\\]/.test(s);
      })
      .map((f) => relative(SRC, f));
    expect(offenders).toEqual([]);
  });

  it("every kind detect() can emit is a token kind, and every token tokenize() emits matches TOKEN_SRC", () => {
    const re = new RegExp(`^${TOKEN_SRC}$`);
    const text =
      "pay x@ybl or a@b.com, HDFC0001234, a/c 1234567890, UTR 412345678901, +91 98765 43210, NIK 3171234567890001, " +
      "OTP 482915, Aadhaar 4821 XXXX 9034, PAN ABCDE1234F, Inspector Rathore, Meera, FIR No. MCC/2026/11842";
    const r = tokenize(text, { names: ["Meera"] });
    const seen = new Set(detect(text, { names: ["Meera"] }).map((d) => d.kind));
    // UTR is kept for token maps stored before REF replaced it; nothing emits it now
    expect([...seen].sort()).toEqual(TOKEN_KINDS.filter((k) => k !== "UTR").sort());
    for (const s of r.spans) expect(s.token).toMatch(re);
  });
});
