import { describe, expect, it } from "vitest";
import { toPublicPack } from "./pack";

const manifest = {
  v: 1,
  caseId: "11111111-1111-4111-8111-111111111111",
  version: 1,
  prevPackId: null,
  playbookId: "in",
  sealedAtClient: "2026-11-29T10:00:00.000Z",
  files: [{ name: "receipt-1.png", kind: "receipt", mime: "image/png", size: 5, sha256: "a".repeat(64) }],
  fieldsSha256: "b".repeat(64),
};
const row = { version: 1, manifest, manifest_sha256: "c".repeat(64), tsr: "AAAA", tsa: "x", tsa_time: "2026-11-29T10:00:01.000Z" };

describe("toPublicPack", () => {
  it("accepts a good row", () => {
    expect(toPublicPack(row)?.tsaTime).toBe("2026-11-29T10:00:01.000Z");
  });
  it.each([
    ["null tsa_time", { ...row, tsa_time: null }],
    ["invalid tsa_time", { ...row, tsa_time: "not a date" }],
    ["missing tsr", { ...row, tsr: null }],
    ["bad manifest", { ...row, manifest: { v: 2 } }],
    ["bad version", { ...row, version: "1" }],
  ])("returns null for %s instead of throwing", (_n, r) => {
    expect(toPublicPack(r)).toBeNull();
  });
});
