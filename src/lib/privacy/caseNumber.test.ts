// F3: police case, FIR, complaint and acknowledgement numbers are identifiers to hide, but never silently a bank
// account. The scammer writes half the chat, so the rule is strict: a case keyword immediately followed by a
// connector ("No.", "number", "ID:", "#") or a slash-style id ("MCC/2026/11842"), then the number. Anything else,
// and any later use of the same digits as an account, stays an account (a missed suspect is worse than an extra).
import { describe, expect, it } from "vitest";
import { tokenizedFixture } from "@/lib/ai/__fixtures__/fixtureChat";
import { rulesExtract } from "@/lib/ai/rules";
import { parseModelOutput, referenceContext } from "@/lib/ai/validate";
import { formatChatForAi } from "@/lib/ai/prompt";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { assertNoRawIdentifiers, detect } from "./detect";
import { tokenize } from "./tokenize";

const kinds = (s: string) => detect(s).map((d) => `${d.kind}:${d.raw}`);

/** A tokenized two-sender chat, as the client prepares it. */
function chatOf(lines: string[], tz = "Asia/Kolkata") {
  const parsed = parseWhatsAppExport(lines.join("\n"), { tz });
  return tokenize(formatChatForAi(parsed.messages), { names: parsed.senders });
}
const modelOut = (suspects: Array<{ token: string; sourceIds: string[] }>) =>
  JSON.stringify({ scamType: "digital_arrest", tactic: "Posed as police.", narrative: "I was told to pay.", timeline: [], payments: [], suspects });

describe("case numbers are their own kind, strictly", () => {
  it.each([
    ["FIR No. MCC/2026/11842 is registered.", "CASE:2026/11842"],
    ["Your case number 202611842377", "CASE:202611842377"],
    ["Complaint ID: 31511250012345", "CASE:31511250012345"],
    ["Acknowledgement number 31511250012345", "CASE:31511250012345"],
    ["Ack no 31511250012345", "CASE:31511250012345"],
    ["case #202611842377", "CASE:202611842377"],
    ["Nomor laporan 2026 1120 8841", "CASE:2026 1120 8841"],
    ["laporan no. 2026 1120 8841", "CASE:2026 1120 8841"],
    ["LP/B/2026/1120/88/SPKT", "CASE:2026/1120/88"],
  ])("%s", (text, want) => {
    expect(kinds(text)).toEqual([want]);
    const t = tokenize(text, { names: [] });
    expect(t.text).toMatch(/\[CASE-1\]/);
    expect(() => assertNoRawIdentifiers(t.text)).not.toThrow();
  });

  it.each([
    "case fee, transfer to 1234567890",
    "complaint closed, pay 50012345678 now",
    "case account 50100482916375",
    "for the case, send to a/c 50100482916375",
    "Account 50100482916375 is linked to the case",
    "This is a very serious case and you must pay 50100482916375",
    "case no. pay/50100482916375",
    "biaya laporan, transfer ke 1234567890",
    "laporan selesai, kirim 50012345678 sekarang",
    "laporan rekening 1234567890",
  ])("not a case number: %s", (text) => {
    expect(detect(text).map((d) => d.kind)).not.toContain("CASE");
  });

  it("never overrides a phone number or an NIK by length", () => {
    expect(kinds("case no 0812-3456-7890")).toEqual(["PH:0812-3456-7890"]);
    expect(kinds("case no 9876543210")).toEqual(["PH:9876543210"]);
    expect(kinds("laporan nomor 3171234567890001")).toEqual(["NIK:3171234567890001"]);
  });

  it("the same digits used later as an account are an account everywhere", () => {
    const text = "case no 1234567890 is open.\nsend to account 1234567890 now";
    expect(detect(text).map((d) => d.kind)).toEqual(["ACC", "ACC"]);
    const id = "nomor laporan 1234567890 sudah dibuat.\nkirim ke rekening 1234567890";
    expect(detect(id).map((d) => d.kind)).toEqual(["ACC", "ACC"]);
  });

  it("an account in a later tokenize call (the receipt) gets its own account token", () => {
    const chat = tokenize("case no 1234567890 is open.", { names: [] });
    expect(chat.text).toContain("[CASE-1]");
    const receipt = tokenize("Account 1234567890", { names: [], existing: chat.map });
    expect(receipt.text).toBe("Account [ACC-1]");
  });

  it("the demo chat's FIR number becomes [CASE-1], and the RBI account stays [ACC-n]", () => {
    const { chat, map } = tokenizedFixture("android-in.txt");
    expect(chat).toContain("FIR No. MCC/[CASE-1] is registered.");
    expect([...map.values()].find((v) => v.value === "50100482916375")?.kind).toBe("ACC");
  });
});

describe("suspects: the user decides on a case number", () => {
  it("'case fee, transfer to 1234567890' is a suspect account (rules and model)", () => {
    for (const line of ["case fee, transfer to account 1234567890", "biaya laporan, transfer ke rekening 1234567890"]) {
      const t = chatOf(["20/11/2026, 21:40 - Officer Desk: Hello", `20/11/2026, 21:41 - Officer Desk: ${line}`, "20/11/2026, 21:45 - Asha Rao: I have transferred ₹5,000"]);
      expect(t.text).toContain("[ACC-1]");
      const input = { country: "in" as const, chat: t.text, receipt: {} };
      expect(rulesExtract(input).suspects.map((s) => s.token)).toContain("[ACC-1]");
      const r = parseModelOutput(modelOut([{ token: "[ACC-1]", sourceIds: ["m2"] }]), referenceContext(input));
      expect(r.ok && r.value.suspects).toEqual([{ token: "[ACC-1]", kind: "ACC", sourceIds: ["m2"] }]);
    }
  });

  it("an FIR number the model lists stays listed for review, marked as a case number", () => {
    const { chat } = tokenizedFixture("android-in.txt");
    const input = { country: "in" as const, chat, receipt: {} };
    // the rules list it too, for the user to decide (round 1: nothing the scammer calls a case number drops out)
    expect(rulesExtract(input).suspects).toContainEqual(expect.objectContaining({ token: "[CASE-1]", needsReview: true, caseLike: true }));
    const r = parseModelOutput(modelOut([{ token: "[CASE-1]", sourceIds: ["m5"] }]), referenceContext(input));
    expect(r.ok && r.value.suspects).toEqual([{ token: "[CASE-1]", kind: "CASE", sourceIds: ["m5"], needsReview: true, caseLike: true }]);
    const id = chatOf(["20/11/2026, 21:40 - Polisi: Nomor laporan 2026 1120 8841 sudah dibuat", "20/11/2026, 21:42 - Dewi: Baik"], "Asia/Jakarta");
    expect(id.text).toContain("[CASE-1]");
  });

  it("an ACC token the chat only ever introduces as a case number is kept for review, not dropped", () => {
    // as if an older detector had tokenized the FIR number as an account
    const old = "m1 | 2026-11-20 21:44 +05:30 | [NAME-1]: FIR No. MCC/[ACC-7] is registered.\nm2 | 2026-11-20 21:52 +05:30 | [NAME-1]: Account: [ACC-8], name: RBI";
    const ctx = referenceContext({ country: "in", chat: old, receipt: {} });
    const r = parseModelOutput(
      modelOut([
        { token: "[ACC-7]", sourceIds: ["m1"] },
        { token: "[ACC-8]", sourceIds: ["m2"] },
      ]),
      ctx,
    );
    expect(r.ok && r.value.suspects).toEqual([
      { token: "[ACC-7]", kind: "ACC", sourceIds: ["m1"], needsReview: true, caseLike: true },
      { token: "[ACC-8]", kind: "ACC", sourceIds: ["m2"] },
    ]);
  });

  it("'case no X' then 'send to account X' is a plain suspect account", () => {
    for (const [a, b] of [
      ["case no 1234567890 is open", "send to account 1234567890 now"],
      ["nomor laporan 1234567890 sudah dibuat", "kirim ke rekening 1234567890 sekarang"],
    ]) {
      const t = chatOf([`20/11/2026, 21:40 - Officer Desk: ${a}`, `20/11/2026, 21:41 - Officer Desk: ${b}`, "20/11/2026, 21:45 - Asha Rao: I have transferred ₹5,000"]);
      expect(t.text).not.toContain("[CASE-");
      const input = { country: "in" as const, chat: t.text, receipt: {} };
      expect(rulesExtract(input).suspects.map((s) => s.token)).toContain("[ACC-1]");
      const r = parseModelOutput(modelOut([{ token: "[ACC-1]", sourceIds: ["m2"] }]), referenceContext(input));
      // an account (never "looks like a case number"); asked about, because the chat also called it a case number
      const acc = r.ok ? r.value.suspects.find((x) => x.token === "[ACC-1]") : undefined;
      expect(acc).toMatchObject({ token: "[ACC-1]", kind: "ACC" });
      expect(acc?.caseLike).toBeUndefined();
    }
  });
});
