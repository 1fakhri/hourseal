// U6 item 5: identifiers break at their natural points (after @ . / - _), never leaving one character alone, and the
// text itself is never changed (no zero-width characters: what is copied or sealed is exactly the value).
import { describe, expect, it } from "vitest";
import { breakSegments } from "./breaks";

const ZW = /[\u200B-\u200D\u2060\uFEFF\u00AD]/;

describe("breakSegments", () => {
  it.each([
    ["secure.helpdesk.mh@okaxis", ["secure.", "helpdesk.", "mh@", "okaxis"]],
    ["rbi.safecustody@oksbi", ["rbi.", "safecustody@", "oksbi"]],
    ["mcc.verifydesk@ybl", ["mcc.", "verifydesk@", "ybl"]],
    ["https://hourseal.vercel.app/verify/Ab3dEfGh_jKlMn-PqRsTu", ["https://", "hourseal.", "vercel.", "app/", "verify/", "Ab3dEfGh_", "jKlMn-", "PqRsTu"]],
    ["dewi.lestari@mail.co.id", ["dewi.", "lestari@", "mail.", "co.", "id"]],
    ["MCC/2026/11842", ["MCC/", "2026/", "11842"]],
  ])("%s", (value, want) => {
    expect(breakSegments(value)).toEqual(want);
  });

  it("a value with no break point stays whole (an account number, a UTR)", () => {
    expect(breakSegments("50100482916375")).toEqual(["50100482916375"]);
    expect(breakSegments("418297365012")).toEqual(["418297365012"]);
    expect(breakSegments("")).toEqual([""]);
  });

  it("never leaves a single character on either side of a break", () => {
    expect(breakSegments("a.bcdef")).toEqual(["a.bcdef"]);
    expect(breakSegments("abcdef.g")).toEqual(["abcdef.g"]);
    expect(breakSegments("x@y")).toEqual(["x@y"]);
    for (const v of ["secure.helpdesk.mh@okaxis", "https://hourseal.vercel.app/verify/a-b_c.d/e", "a.b.c.d.e.f", "ab-c_de/f@gh"]) {
      const segs = breakSegments(v);
      for (const s of segs) expect(s.length, `${v}: ${JSON.stringify(segs)}`).toBeGreaterThanOrEqual(2);
    }
  });

  it("joins back to exactly the value, with no zero-width character added", () => {
    for (const v of ["secure.helpdesk.mh@okaxis", "https://hourseal.vercel.app/verify/Ab3dEfGh_jKlMn-PqRsTu", "7712 0100 9834 105", "a.b"]) {
      expect(breakSegments(v).join("")).toBe(v);
      expect(breakSegments(v).join("")).not.toMatch(ZW);
    }
  });
});
