// S2b item 3 (re-review 3, B): extraction waits for "Who are you in this chat?"; nothing guesses the victim.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { t } from "@/i18n";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { DEMO_VICTIM } from "@/lib/demo/start";
import { chosenVictim, extractWait, initialVictim } from "./victim";

const base = readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__/android-in.txt"), "utf8");
// B: the scammer opens with "I have sent ₹1 to verify your number"
const opener = base.replace("20/11/2026, 21:41 - Mumbai Cyber Cell: Madam,", "20/11/2026, 21:40 - Mumbai Cyber Cell: I have sent ₹1 to verify your number.\n20/11/2026, 21:41 - Mumbai Cyber Cell: Madam,");

describe("S2b item 3: the victim is chosen before extraction", () => {
  const parsed = parseWhatsAppExport(opener, { tz: "Asia/Kolkata" });
  const ready = { hasInput: true, busy: false, needsOrder: false };

  it("B: with no victim picked, Extract waits (before any request is built); an old 'I'd rather not say' is no answer", () => {
    expect(extractWait({ ...ready, chat: { senders: parsed.senders, victim: undefined } })).toBe(t.evidence.extract.chooseVictim);
    expect(extractWait({ ...ready, chat: { senders: parsed.senders, victim: "" } })).toBe(t.evidence.extract.chooseVictim);
    expect(extractWait({ ...ready, chat: { senders: parsed.senders, victim: "Someone else" } })).toBe(t.evidence.extract.chooseVictim);
    expect(extractWait({ ...ready, chat: { senders: parsed.senders, victim: "Meera Iyer" } })).toBeNull();
    // a receipt alone needs no answer
    expect(extractWait({ ...ready, chat: null })).toBeNull();
    // the earlier waits come first
    expect(extractWait({ ...ready, hasInput: false, chat: null })).toBe(t.evidence.extract.needs);
  });

  it("the chosen victim is what the request carries; with none it carries none (and the server refuses it)", () => {
    const req = (victim?: string) =>
      buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country: "in", messages: parsed.messages, senders: parsed.senders, receipts: [], victim: chosenVictim({ senders: parsed.senders, victim }), map: new Map() });
    expect(req("Meera Iyer").body.victimSender).toMatch(/^\[NAME-\d+\]$/);
    expect(req("").body.victimSender).toBeUndefined();
  });

  it("the picker starts on the earlier answer or the demo's victim; else nobody, not even a chat's only sender", () => {
    expect(initialVictim(parsed.senders, "Meera Iyer")).toBe("Meera Iyer");
    expect(initialVictim(parsed.senders, "")).toBeUndefined();
    expect(initialVictim(parsed.senders, undefined)).toBeUndefined();
    expect(initialVictim(parsed.senders, undefined, DEMO_VICTIM.in)).toBe("Meera Iyer");
    expect(initialVictim(["Dewi Lestari", "CS Bank Nusantara"], undefined, DEMO_VICTIM.id)).toBe("Dewi Lestari");
    // X5: a one-sender chat is often the scammer's side only; the user taps who they are
    expect(initialVictim(["Mumbai Cyber Cell"], undefined)).toBeUndefined();
    expect(initialVictim(["Meera Iyer"], "Meera Iyer")).toBe("Meera Iyer");
    expect(initialVictim(parsed.senders, "Gone"), "a name not in this chat").toBeUndefined();
  });
});
