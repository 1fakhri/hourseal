import { describe, expect, it } from "vitest";
import { PREVIEW_SEED, rosette, rosetteRings } from "@/lib/seal/rosette";
import { isIdentifier } from "./FormSteps";
import { stepsDone, tsaShort } from "./EvidenceRail";

describe("the seal before sealing (taste-9 ruling 2)", () => {
  it("counts the finished steps a seal waits on: evidence, check, report", () => {
    expect(stepsDone("evidence")).toBe(0);
    expect(stepsDone("review")).toBe(1);
    expect(stepsDone("report")).toBe(2);
    expect(stepsDone("sealed")).toBe(3);
  });

  it("splits the generic rosette into three bands at rail and phone-mark sizes, every line in one band", () => {
    for (const [variant, size] of [
      ["full", 200],
      ["stamp", 40],
    ] as const) {
      const d = rosette(PREVIEW_SEED, { variant, size });
      const bands = rosetteRings(d);
      expect(bands.every((b) => b.length > 0), variant).toBe(true);
      expect(bands.flat()).toHaveLength(d.paths.length);
    }
  });
});

describe("tsaShort", () => {
  it("names the authority in one word", () => {
    expect(tsaShort("DigiCert SHA256 RSA4096 Timestamp Responder 2025 1")).toBe("DigiCert");
    expect(tsaShort("FreeTSA.org TSA")).toBe("FreeTSA");
  });
});

describe("isIdentifier (identifiers in tabular figures, taste-9 ruling 5)", () => {
  it("marks numbers grouped by spaces and handles, never a sentence, an amount or a date", () => {
    expect(isIdentifier("+91 54019 27386")).toBe(true);
    expect(isIdentifier("7712 0100 9834 105")).toBe(true);
    expect(isIdentifier("418297365012")).toBe(true);
    expect(isIdentifier("secure.helpdesk.mh@okaxis")).toBe(true);
    expect(isIdentifier("12 Des 2026, 19.53 WIB")).toBe(false);
    expect(isIdentifier("I paid 50000 to them on the call")).toBe(false);
    expect(isIdentifier("12-12-2026")).toBe(false);
  });
});
