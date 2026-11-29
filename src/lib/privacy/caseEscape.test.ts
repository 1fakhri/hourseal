// F3 round 1 (I1): the scammer must not be able to hide their account behind a case keyword. A case-like number
// followed by a payment or account word is an account; and every case number the scammer's side writes is listed as
// a suspect for the user to decide ("This looks like a case number, not a bank account. Remove it?").
import { describe, expect, it } from "vitest";
import { formatChatForAi } from "@/lib/ai/prompt";
import { rulesExtract } from "@/lib/ai/rules";
import { parseModelOutput, referenceContext } from "@/lib/ai/validate";
import { tokenizedFixture } from "@/lib/ai/__fixtures__/fixtureChat";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { detect } from "./detect";
import { tokenize } from "./tokenize";

function chatOf(lines: string[], tz = "Asia/Kolkata") {
  const parsed = parseWhatsAppExport(lines.join("\n"), { tz });
  return tokenize(formatChatForAi(parsed.messages), { names: parsed.senders });
}
const emptyModel = JSON.stringify({ scamType: "other", tactic: "Asked for money.", narrative: "I was asked to pay.", timeline: [], payments: [], suspects: [] });
const victimPays = "20/11/2026, 21:45 - Asha Rao: I have transferred ₹5,000";

describe("a payment or account word after the number makes it an account", () => {
  it.each([
    "Case number 50100123456789. Transfer the fee here.",
    "case #50100123456789 is your refund account",
    "Complaint ID 50100123456789, pay the fee to it",
    "Nomor laporan 50100123456789. Transfer biayanya ke sini.",
    "laporan no. 50100123456789 adalah rekening pengembalian dana",
  ])("%s", (text) => {
    expect(detect(text).map((d) => d.kind)).toEqual(["ACC"]);
  });

  it("an FIR number followed by an ordinary sentence stays a case number", () => {
    expect(detect("FIR No. MCC/2026/11842 is registered.").map((d) => d.kind)).toEqual(["CASE"]);
    expect(detect("Nomor laporan 2026 1120 8841 sudah dibuat.").map((d) => d.kind)).toEqual(["CASE"]);
  });
});

describe("every case number on the scammer's side is a suspect for review", () => {
  for (const [label, line] of [
    ["English escape 1", "Case number 50100123456789. Transfer the fee here."],
    ["English escape 2", "case #50100123456789 is your refund account"],
    ["Indonesian escape", "Nomor laporan 50100123456789. Transfer biayanya ke sini."],
  ] as const) {
    it(`${label}: listed as a suspect by rules and after the model`, () => {
      const t = chatOf(["20/11/2026, 21:40 - Officer Desk: Hello", `20/11/2026, 21:41 - Officer Desk: ${line}`, victimPays]);
      const input = { country: "in" as const, chat: t.text, receipt: {} };
      const tok = [...t.map].find(([, v]) => v.value.replace(/\D/g, "") === "50100123456789")![0];
      expect(rulesExtract(input).suspects.map((s) => s.token)).toContain(tok);
      const r = parseModelOutput(emptyModel, referenceContext(input));
      expect(r.ok && r.value.suspects.map((s) => s.token)).toContain(tok);
    });
  }

  it("the demo FIR number is a case-like suspect in review, from rules and after the model, never a plain account", () => {
    const { chat } = tokenizedFixture("android-in.txt");
    const input = { country: "in" as const, chat, receipt: {} };
    const fir = { token: "[CASE-1]", kind: "CASE", sourceIds: ["m5"], needsReview: true, caseLike: true };
    expect(rulesExtract(input).suspects).toContainEqual(fir);
    const r = parseModelOutput(emptyModel, referenceContext(input));
    expect(r.ok && r.value.suspects).toContainEqual(fir);
  });

  it("Indonesian: a police report number from the scammer is a case-like suspect in review", () => {
    const t = chatOf(["20/11/2026 21.40 - Polisi Desk: Nomor laporan 2026 1120 8841 sudah dibuat.", "20/11/2026 21.42 - Dewi Lestari: Sudah saya transfer."], "Asia/Jakarta");
    const input = { country: "id" as const, chat: t.text, receipt: {} };
    const r = parseModelOutput(emptyModel, referenceContext(input));
    expect(r.ok && r.value.suspects).toContainEqual({ token: "[CASE-1]", kind: "CASE", sourceIds: ["m1"], needsReview: true, caseLike: true });
  });

  it("a case number only the victim writes is not listed", () => {
    const t = chatOf(["20/11/2026, 21:40 - Officer Desk: Hello", "20/11/2026, 21:41 - Asha Rao: My complaint ID: 31511250012345", victimPays]);
    const input = { country: "in" as const, chat: t.text, receipt: {}, victimSender: "[NAME-2]" };
    const r = parseModelOutput(emptyModel, referenceContext(input));
    expect(r.ok && r.value.suspects.map((s) => s.token)).not.toContain("[CASE-1]");
  });
});
