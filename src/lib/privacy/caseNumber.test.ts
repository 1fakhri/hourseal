// F3: police case, FIR, complaint and acknowledgement numbers are identifiers to hide, but never a bank account.
import { describe, expect, it } from "vitest";
import { tokenizedFixture } from "@/lib/ai/__fixtures__/fixtureChat";
import { rulesExtract } from "@/lib/ai/rules";
import { parseModelOutput, referenceContext } from "@/lib/ai/validate";
import { assertNoRawIdentifiers, detect } from "./detect";
import { tokenize } from "./tokenize";

const kinds = (s: string) => detect(s).map((d) => `${d.kind}:${d.raw}`);

describe("case numbers are their own kind", () => {
  it.each([
    ["FIR No. MCC/2026/11842 is registered.", "CASE:2026/11842"],
    ["Your case number 202611842377", "CASE:202611842377"],
    ["Complaint ID: 31511250012345", "CASE:31511250012345"],
    ["Acknowledgement number 31511250012345", "CASE:31511250012345"],
    ["Ack no 31511250012345", "CASE:31511250012345"],
    ["Nomor laporan 2026 1120 8841", "CASE:2026 1120 8841"],
    ["LP/B/2026/1120/88/SPKT", "CASE:2026/1120/88"],
  ])("%s", (text, want) => {
    expect(kinds(text)).toEqual([want]);
    const t = tokenize(text, { names: [] });
    expect(t.text).toMatch(/\[CASE-1\]/);
    expect(() => assertNoRawIdentifiers(t.text)).not.toThrow();
  });

  it("an account keyword between the case word and the number keeps it an account", () => {
    expect(kinds("case account 50100482916375")).toEqual(["ACC:50100482916375"]);
    expect(kinds("for the case, send to a/c 50100482916375")).toEqual(["ACC:50100482916375"]);
  });

  it("a case word after the number, or far before it, does not make it a case number", () => {
    expect(kinds("Account 50100482916375 is linked to the case")).toEqual(["ACC:50100482916375"]);
    expect(kinds("This is a very serious case and you must pay 50100482916375")).toEqual(["ACC:50100482916375"]);
  });

  it("the demo chat's FIR number becomes [CASE-1], and the RBI account stays [ACC-n]", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    expect(chat).toContain("FIR No. MCC/[CASE-1] is registered.");
    expect([...map.values()].find((v) => v.value === "50100482916375")?.kind).toBe("ACC");
  });
});

describe("a case number is never a suspect", () => {
  const { chat } = tokenizedFixture("android-in.txt");
  const input = { country: "in" as const, chat, receipt: {} };

  it("rules extraction does not list it", () => {
    const out = rulesExtract(input);
    expect(out.suspects.map((s) => s.token)).not.toContain("[CASE-1]");
  });

  it("the validator drops a [CASE-n] suspect from the model", () => {
    const ctx = referenceContext(input);
    const out = JSON.stringify({
      scamType: "digital_arrest",
      tactic: "Posed as police.",
      narrative: "I was told I was under digital arrest.",
      timeline: [],
      payments: [],
      suspects: [{ token: "[CASE-1]", sourceIds: ["m5"] }],
    });
    const r = parseModelOutput(out, ctx);
    expect(r.ok && r.value.suspects).toEqual([]);
  });

  it("the validator drops an ACC token the chat only ever introduces as a case number", () => {
    // as if an older detector had tokenized the FIR number as an account
    const old = "m1 | 2026-11-20 21:44 +05:30 | [NAME-1]: FIR No. MCC/[ACC-7] is registered.\nm2 | 2026-11-20 21:52 +05:30 | [NAME-1]: Account: [ACC-8], name: RBI";
    const ctx = referenceContext({ country: "in", chat: old, receipt: {} });
    const out = JSON.stringify({
      scamType: "digital_arrest",
      tactic: "Posed as police.",
      narrative: "I was told to pay.",
      timeline: [],
      payments: [],
      suspects: [
        { token: "[ACC-7]", sourceIds: ["m1"] },
        { token: "[ACC-8]", sourceIds: ["m2"] },
      ],
    });
    const r = parseModelOutput(out, ctx);
    expect(r.ok && r.value.suspects.map((s) => s.token)).toEqual(["[ACC-8]"]);
  });
});
