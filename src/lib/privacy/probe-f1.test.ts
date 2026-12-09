// F1 review round 1: the reviewer's probes (scratchpad/probe-f1 p1, p2, p5) as tests. Every case goes through the
// real chat path: formatChatForAi (message header included) and then tokenize, exactly as the device sends it.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { adversarialBound, timeMs } from "@/lib/testing/timing";
import { buildAiRequest, prepareChat } from "@/lib/ai/request";
import { formatChatForAi } from "@/lib/ai/prompt";
import { parseWhatsAppExport, type ChatMessage } from "@/lib/chat/parse";
import { assertNoRawIdentifiers, detokenize, tokenize, type TokenMap } from "./tokenize";
import { roundTripOf } from "./testing";

const msg = (id: string, sender: string, text: string, min = 41): ChatMessage =>
  ({ id, line: 1, at: `2026-11-20T21:${min}:00+05:30`, sender, text, attachments: [], system: false }) as ChatMessage;
/** One message as sent (a system-sender line, so the body's tokens start at 1): the body, guard-checked. */
function sent(text: string): string {
  const t = tokenize(formatChatForAi([msg("m1", "", text)]), { names: [] }).text;
  expect(() => assertNoRawIdentifiers(t), text).not.toThrow();
  return t.slice(t.indexOf(": ") + 2);
}

describe("I1: one-time codes the first round let through", () => {
  it.each([
    ["OTP is 48.29.15", "482915"],
    ["OTP 4829,15", "482915"],
    ["OTP 482.915", "482915"],
    ["code: 4 8 2 9 1 5", "482915"],
    ["Your OTP: 4829-15", "482915"],
    ["my otp was sent to me this morning, it is 482915", "482915"],
    ["OTP482915", "482915"],
    ["otp-482915", "482915"],
    ["OTP 482 915", "482915"],
    ["PIN ४८२९१५", "482915"],
    ["kode verifikasi Anda 482915", "482915"],
    ["kodenya 482915", "482915"],
  ])("%j: no digit of the code is sent", (text) => {
    const body = sent(text);
    expect(body).toMatch(/\[OTP-1\]/);
    expect(body.replace(/\[[A-Z]+-\d+\]/g, "")).not.toMatch(/\d/);
  });

  it("a bare reply is a code when a message just before it asks for one (any sender), not otherwise", () => {
    const chat = [
      msg("m1", "Scam", "Tell me the OTP you got on your phone now sir", 41),
      msg("m2", "Rahul", "482915", 42),
      msg("m3", "Scam", "Send the code", 43),
      msg("m4", "Rahul", "731 554", 44),
      msg("m5", "Rahul", "48.29.15", 45),
      msg("m6", "Scam", "ok", 46),
      msg("m7", "Scam", "how many rupees do you have left?", 47),
      msg("m8", "Rahul", "4000", 48),
    ];
    const map: TokenMap = new Map();
    const r = prepareChat(chat, { names: ["Scam", "Rahul"], map });
    expect(r.text).not.toMatch(/482915|731 554|48\.29\.15/);
    expect(r.text).toMatch(/m2 \| [^\n]*: \[OTP-1\]\n/);
    expect(r.text).toMatch(/m4 \| [^\n]*: \[OTP-2\]\n/);
    // more than 3 messages after the last mention: an ordinary number stays
    expect(r.text).toMatch(/m8 \| [^\n]*: 4000$/);
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    // "48.29.15" has the digits of "482915": the same code, the same token
    expect([...map.values()].filter((v) => v.kind === "OTP").map((v) => v.value)).toEqual(["482915", "731 554"]);
    expect(r.text).toMatch(/m5 \| [^\n]*: \[OTP-1\]\n/);
    expect(detokenize(r.text, map)).toContain("731 554");
  });

  it("a bare code in a multi-line or padded message is hidden too (spans on the formatted line)", () => {
    const chat = [
      msg("m1", "Scam", "Tell me the OTP you got", 41),
      msg("m2", "Rahul", "\n482915\n", 42),
      msg("m3", "Scam", "and the other code", 43),
      msg("m4", "Rahul", "  731 554  ", 44),
      msg("m5", "Scam", "PIN please", 45),
      msg("m6", "Rahul", "\r\n  4829 15 \r\n\n", 46),
    ];
    const map: TokenMap = new Map();
    const r = prepareChat(chat, { names: ["Scam", "Rahul"], map });
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    expect(r.text.match(/\[OTP-\d\]/g)).toHaveLength(3);
    // no digit at all outside the message headers and the tokens
    const bodies = r.text.split("\n").map((l) => l.replace(/^m\d+ \| [^|]+\| /, "").replace(/\[[A-Z]+-\d+\]/g, ""));
    expect(bodies.join("\n")).not.toMatch(/\d/);
    // each token holds exactly the code, nothing around it ("4829 15" has the digits of "482915": the same token)
    expect([...map.values()].filter((v) => v.kind === "OTP").map((v) => v.value)).toEqual(["482915", "731 554"]);
    expect(r.text).toMatch(/m6 \| [^\n]*: \n +\[OTP-1\]/);
  });

  // round 2 (reviewer probe p6): the bare reply three messages after "Please share the OTP sent to your phone"
  it.each([
    "482915",
    "731 554",
    "\n482915\n",
    "  731 554  ",
    "48.29.15",
    "4829,15",
    "482-915",
    "482915.",
    "4829  15",
    '"482915"',
    "“482915”",
    "(482915)",
    "482915!",
    "\u{1D7D2}\u{1D7D6}\u{1D7D0}\u{1D7D7}\u{1D7CF}\u{1D7D3}", // mathematical bold 482915
    "४८२९१५",
    "482\u200B915",
    "482915\r\n",
    "48291511",
    "4829",
  ])("bare reply %j after an OTP request is never sent raw", (reply) => {
    const chat = [
      msg("m1", "Scam", "Please share the OTP sent to your phone", 40),
      msg("m2", "Rahul", "ok wait", 41),
      msg("m3", "Scam", "hurry sir", 42),
      msg("m4", "Rahul", reply, 43),
    ];
    const map: TokenMap = new Map();
    const r = prepareChat(chat, { names: ["Scam", "Rahul"], map });
    expect(() => assertNoRawIdentifiers(r.text)).not.toThrow();
    const last = r.text.slice(r.text.indexOf("m4 | "));
    const body = last.slice(last.indexOf("]: ") + 3);
    expect(body, JSON.stringify(reply)).toMatch(/\[OTP-1\]/);
    // nothing digit-like is left in the reply: ASCII, Devanagari or mathematical digits
    expect(body.replace(/\[OTP-1\]/, ""), JSON.stringify(reply)).not.toMatch(/[\p{Nd}]/u);
    expect([...map.values()].find((v) => v.kind === "OTP")?.value.replace(/\D/g, "").length ?? 0).toBeGreaterThanOrEqual(reply === "4829" ? 4 : 0);
  });

  it("a reply that is not only a code, or comes more than 3 messages later, stays as written", () => {
    const mk = (texts: Array<[string, string]>) => texts.map(([s, t], i) => msg(`m${i + 1}`, s, t, 40 + i));
    const far = prepareChat(mk([["Scam", "send OTP"], ["Rahul", "a"], ["Scam", "b"], ["Rahul", "c"], ["Rahul", "482915"]]), { names: ["Scam", "Rahul"], map: new Map() });
    expect(far.text.split("\n").pop()).toMatch(/: 482915$/);
    const amount = prepareChat(mk([["Scam", "send OTP"], ["Rahul", "I paid Rs 50000"]]), { names: ["Scam", "Rahul"], map: new Map() });
    expect(amount.text).toContain("I paid Rs 50000");
  });

  it("bare-code detection stays linear on 100k characters of white space (ratio bound)", () => {
    const run = (text: string) => () => void prepareChat([msg("m1", "Scam", "send the OTP", 40), msg("m2", "Rahul", text, 41)], { names: ["Scam", "Rahul"], map: new Map(), max: 1_000_000 });
    const bound = adversarialBound(run("lorem ipsum ".repeat(Math.ceil(100_000 / 12)).slice(0, 100_000)));
    for (const ws of [" ".repeat(100_000), " ".repeat(100_000) + "x", "\t ".repeat(50_000) + "4", '"'.repeat(50_000) + "482915"]) {
      expect(timeMs(run(ws))).toBeLessThan(bound);
    }
  });

  it("amounts and dates near a keyword stay", () => {
    for (const t of ["Rs 4,829 code", "verification fee Rs 5000", "kode berlaku sampai 20.11.2026", "verification at 21.38"]) {
      expect(sent(t), t).toBe(t);
    }
  });
});

describe("Aadhaar and PAN shapes", () => {
  it.each([
    "Aadhaar 1234 5678 9012",
    "aadhaar XXXX XXXX 9034",
    "UID: 1234-5678-9012",
    "aadhar no 123456789012",
    "aadhaar xxxx-xxxx-9034",
    "aadhaar 1234 5678 XXXX",
    "aadhaar XXXXXXXX9034",
    "PAN ABCDE1234F",
    "pan abcde1234f",
    "PAN: ABCDE 1234 F",
    "PAN ABCDE-1234-F",
  ])("%j is hidden and the raw form is refused", (t) => {
    const body = sent(t);
    expect(body).toMatch(/\[(?:AADHAAR|PAN|ACC|UTR)-1\]/);
    expect(body).not.toMatch(/\d{4}|ABCDE|abcde/);
    expect(() => assertNoRawIdentifiers(t)).toThrow();
  });
  it("ordinary all-caps or spaced text is not a PAN", () => {
    expect(sent("I paid since 2026 a lot")).toBe("I paid since 2026 a lot");
  });
});

describe("titled names: titles in any case, capitalized or hyphenated names", () => {
  it.each([
    ["Inspector Vikram Rathore called", "Inspector [NAME-1] called"],
    ["INSPECTOR VIKRAM RATHORE", "INSPECTOR [NAME-1]"],
    ["Insp. Vikram Rathore", "Insp. [NAME-1]"],
    ["SI Rajesh", "SI [NAME-1]"],
    ["Mr. Sharma", "Mr. [NAME-1]"],
    ["Pak Budi Santoso", "Pak [NAME-1]"],
    ["Ibu Sari", "Ibu [NAME-1]"],
    ["Officer O'Brien", "Officer [NAME-1]"],
    ["Dr. Anjali Mehta-Rao", "Dr. [NAME-1]"],
    ["CBI officer Rakesh Kumar", "CBI officer [NAME-1]"],
    ["dr. Anjali spoke", "dr. [NAME-1] spoke"],
  ])("%j -> %j", (t, out) => {
    expect(sent(t)).toBe(out);
  });
  it.each(["inspector vikram", "Verifikasi belum selesai Bu. Mohon transfer", "Baik Bu, mohon", "HP Ibu. Jika tidak", "Pak. Tolong", "ibu saya"])(
    "%j has no name",
    (t) => {
      expect(sent(t)).toBe(t);
    },
  );
});

describe("the shipped demo chats (p5): names hidden, nothing over-redacted", () => {
  const fx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
  const names = (file: string, tz: string, country: "in" | "id") => {
    const p = parseWhatsAppExport(fx(file), { tz });
    const map: TokenMap = new Map();
    buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country, messages: p.messages, senders: p.senders, receipts: [null], map });
    return {
      names: [...map.values()].filter((v) => v.kind === "NAME").map((v) => v.value).sort(),
      otps: [...map.values()].filter((v) => v.kind === "OTP").map((v) => v.value),
    };
  };
  it("India: the senders and Inspector Rathore", () => {
    expect(names("android-in.txt", "Asia/Kolkata", "in").names).toEqual(["Meera Iyer", "Mumbai Cyber Cell", "Rathore"].sort());
  });
  it("Indonesia: the senders only (not 'Mohon'), and the OTP", () => {
    const r = names("android-id.txt", "Asia/Jakarta", "id");
    // "Ibu Dewi" is Dewi Lestari: one label, so one map entry (UI gate 2, M1)
    expect(r.names).toEqual(["CS Bank Nusantara", "Dewi Lestari"].sort());
    expect(r.otps).toEqual(["482915"]);
  });
});

describe("fuzz (p2 alphabet, seeded): guard(tokenize(x)) never throws", () => {
  it("holds for 20000 random strings", () => {
    const A = ["OTP", "code", "PIN", "kode", "verification", " ", "  ", "-", "\n", ".", ",", ":", "Inspector ", "Mr. ", "Pak ", "Vikram ", "Rathore ", "Sub-Inspector ", "Budi Santoso Wijaya Kusuma ", "1234", "5", "67", "8", "9", "XXXX", "xxxx", "ABCDE", "F", "Q", "@", "ok", "Rs ", "₹", "Rp ", "[OTP-1]", "[NAME-2]", "20 Nov 2026", "21:41", "aadhaar ", "UTR ", "rupees", "m", "\u200B", "٣", "a", "Rahul", "Rahul Verma ", "IFSC ", "SBIN0", "001234", "INSP. ", "otp", "48.29", ",15", "dot", "Bu. ", "Mohon "];
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    for (let n = 0; n < 20000; n++) {
      const len = 1 + Math.floor(rnd() * 25);
      let s = "";
      for (let i = 0; i < len; i++) s += A[Math.floor(rnd() * A.length)];
      const r = tokenize(s, { names: ["Rahul Verma", "Vikram"] });
      expect(() => assertNoRawIdentifiers(r.text), JSON.stringify(s)).not.toThrow();
      expect(detokenize(r.text, r.map)).toBe(roundTripOf(s, r));
    }
    // about 1.3 s alone; a full parallel run can take it past vitest's 5 s default, so it gets its own budget
  }, 30_000);
});
