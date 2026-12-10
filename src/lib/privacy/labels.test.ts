// UI gate 2, M1/M2: "What the AI sees" gives one person one label, a case number [CASE-n] and a reference [REF-n] in
// both countries, and its "Hidden here" counts follow those kinds. The labels come from tokenize(), so the AI gets
// exactly these labels too (the request body is what the panel shows). Expected values come from the fixtures.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAiRequest } from "@/lib/ai/request";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { hiddenByKind } from "@/lib/case/aiSees";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import { rulesExtract } from "@/lib/ai/rules";
import { suspectPolicy } from "@/lib/ai/roles";
import { parseChatLines } from "@/lib/ai/prompt";
import { eventText } from "@/lib/playbooks/render";
import { displayTimeline } from "@/lib/review/buildFields";
import type { ChatMessage } from "@/lib/chat/parse";
import { assertNoRawIdentifiers, detokenize, tokenize, type TokenMap } from "./tokenize";

const chatFx = (n: string) => readFileSync(resolve(process.cwd(), "src/lib/chat/__fixtures__", n), "utf8");
const ocr = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/ocr/__fixtures__", n), "utf8")) as OcrResult;
const CASEID = "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10";

function request(country: "in" | "id") {
  const tz = country === "in" ? "Asia/Kolkata" : "Asia/Jakarta";
  const parsed = parseWhatsAppExport(chatFx(country === "in" ? "android-in.txt" : "android-id.txt"), { tz });
  const receipt = parseReceipt(ocr(country === "in" ? "upi-receipt.ocr.json" : "bca-receipt.ocr.json"), country === "in" ? "IN" : "ID");
  const map: TokenMap = new Map();
  const victim = country === "in" ? "Meera Iyer" : "Dewi Lestari";
  const req = buildAiRequest({ caseId: CASEID, country, messages: parsed.messages, senders: parsed.senders, receipts: [receipt], victim, map });
  const label = (raw: string) => [...map].find(([, v]) => v.value === raw)?.[0];
  return { req, map, receipt, victim, label };
}

describe("one person, one label (M1), under the commit review's limits", () => {
  it("India: the victim's chat name and the receipt's exact payer name share her label", () => {
    const { req, victim, label } = request("in");
    const meera = label(victim)!;
    expect(meera).toMatch(/^\[NAME-\d+\]$/);
    expect(req.body.victimSender).toBe(meera);
    // the same name exactly, any case or spacing, NFKC: one label
    const map: TokenMap = new Map();
    const links = { names: ["Meera Iyer"], senders: ["Meera Iyer"], victims: ["Meera Iyer"] };
    const t1 = tokenize("Meera Iyer: hi", { names: ["Meera Iyer"], existing: map, links });
    const t2 = tokenize("MEERA  IYER", { names: ["MEERA  IYER"], existing: map, links });
    expect(t2.text).toBe(t1.spans[0].token);
  });

  it("a look-alike of the victim's name never takes her label (security: 'Meera lyer', Cyrillic е, '1yer', 'Mee ra')", () => {
    const victim = "Meera Iyer";
    for (const fake of ["Meera lyer", "M\u0435era Iyer", "Meera 1yer", "Mee ra Iyer"]) {
      const map: TokenMap = new Map();
      const links = { names: [victim, fake], senders: [victim, fake], victims: [victim] };
      const r = tokenize(`${victim}: hi\n${fake}: send money`, { names: [victim, fake], existing: map, links });
      const [mine, theirs] = r.spans.filter((x) => x.kind === "NAME").map((x) => x.token);
      expect(theirs, fake).not.toBe(mine);
    }
  });

  it("fix round 1: math-bold, fullwidth, Cyrillic and 'Meera lyer' each get their own label, as a sender and in text", () => {
    const victim = "Meera Iyer";
    const fakes = ["\u{1D40C}\u{1D41E}\u{1D41E}\u{1D42B}\u{1D41A} \u{1D408}\u{1D432}\u{1D41E}\u{1D42B}", "\uFF2D\uFF45\uFF45\uFF52\uFF41 \uFF29\uFF59\uFF45\uFF52", "M\u0435era Iyer", "Meera lyer"];
    expect(fakes[0]).toBe("𝐌𝐞𝐞𝐫𝐚 𝐈𝐲𝐞𝐫");
    expect(fakes[1]).toBe("Ｍｅｅｒａ Ｉｙｅｒ");
    const names = [victim, ...fakes];
    const links = { names, senders: [victim, ...fakes], victims: [victim] };
    const map: TokenMap = new Map();
    const mine = tokenize(victim, { names, existing: map, links }).spans[0].token;
    const labels = fakes.map((fake) => {
      // as a sender
      const sent = tokenize(fake, { names, existing: map, links }).spans.filter((x) => x.kind === "NAME");
      // in a message's text, beside the victim's own name
      const said = tokenize(`${victim}, this is ${fake} from the bank`, { names, existing: map, links }).spans.filter((x) => x.kind === "NAME");
      expect(sent.map((x) => x.raw), fake).toEqual([fake]);
      expect(said.map((x) => x.raw), fake).toEqual([victim, fake]);
      expect(said[0].token).toBe(mine);
      expect(sent[0].token, fake).not.toBe(mine);
      expect(said[1].token, fake).toBe(sent[0].token);
      return sent[0].token;
    });
    expect(new Set([mine, ...labels]).size).toBe(fakes.length + 1);
    // the same holds without links, and through a whole request
    for (const fake of fakes) {
      const r = tokenize(`${victim} ${fake}`, { names: [victim, fake] });
      expect(r.spans[1].token, fake).not.toBe(r.spans[0].token);
    }
  });

  it("fix round 1 (scanner): the Kelvin, Ohm and Angstrom signs never fold into the victim's name, as a sender or in text", () => {
    const cases: [string, string][] = [
      ["Kiran Rao", "\u212Airan Rao"], // KELVIN SIGN: lowercases to "k"
      ["\u03C9mar Shah", "\u2126mar Shah"], // OHM SIGN: lowercases to "ω"
      ["\u00E5sa Lind", "\u212Bsa Lind"], // ANGSTROM SIGN: lowercases to "å"
    ];
    for (const [victim, fake] of cases) {
      expect(fake.toLowerCase(), fake).toBe(victim.toLowerCase()); // what a bare toLowerCase key would merge
      const names = [victim, fake];
      const links = { names, senders: names, victims: [victim] };
      const map: TokenMap = new Map();
      const mine = tokenize(victim, { names, existing: map, links }).spans[0].token;
      const sent = tokenize(fake, { names, existing: map, links }).spans;
      const said = tokenize(`${victim}, this is ${fake}`, { names, existing: map, links }).spans;
      expect(sent.map((x) => x.raw), fake).toEqual([fake]);
      expect(said.map((x) => x.raw), fake).toEqual([victim, fake]);
      expect(sent[0].token, fake).not.toBe(mine);
      expect(said[0].token, fake).toBe(mine);
      expect(said[1].token, fake).toBe(sent[0].token);
      // and with no links at all
      const r = tokenize(`${victim} ${fake}`, { names });
      expect(r.spans[1].token, fake).not.toBe(r.spans[0].token);
    }
  });

  it("fix round 1 (scanner): a receipt's 'MEERA IYER' still shares the chat's 'Meera Iyer' label", () => {
    const names = ["Meera Iyer", "MEERA IYER"];
    const links = { names, senders: ["Meera Iyer"], victims: ["Meera Iyer", "MEERA IYER"] };
    const map: TokenMap = new Map();
    const chat = tokenize("Meera Iyer: hello", { names, existing: map, links }).spans[0].token;
    expect(tokenize("Payer: MEERA IYER", { names, existing: map, links, as: undefined }).spans[0].token).toBe(chat);
    expect(tokenize("MEERA   IYER", { names, existing: map }).spans[0].token).toBe(chat);
  });

  it("fix round 2: a third party's full name in another case is one label across chat and receipt, in both orders", () => {
    const names = ["Meera Iyer", "Rahul Sharma", "RAHUL SHARMA"];
    const links = { names, senders: ["Meera Iyer"], victims: ["Meera Iyer"] };
    for (const [first, second] of [["Rahul Sharma", "RAHUL SHARMA"], ["RAHUL SHARMA", "Rahul Sharma"]]) {
      const map: TokenMap = new Map();
      const a = tokenize(`Meera Iyer: pay ${first} now`, { names, existing: map, links, senders: [{ start: 0, end: 10 }] });
      const b = tokenize(second, { names, existing: map, links });
      const one = a.spans.find((x) => x.raw === first)!.token;
      expect(b.spans[0].token, `${first} then ${second}`).toBe(one);
      // and when only the chat's spelling is in the names
      const m2: TokenMap = new Map();
      const l2 = { names: ["Meera Iyer", first], senders: ["Meera Iyer"], victims: ["Meera Iyer"] };
      const c = tokenize(`${first} and ${second}`, { names: [...l2.names, second], existing: m2, links: l2 });
      expect(c.spans[1].token).toBe(c.spans[0].token);
    }
    // a first name alone still links to it in its own case only
    const map: TokenMap = new Map();
    const opts = { names: ["Rahul Sharma", "RAHUL SHARMA", "rahul", "RAHUL"], links: { names: ["Rahul Sharma"], senders: [], victims: [] }, existing: map };
    const r = tokenize("Rahul Sharma, RAHUL SHARMA, Rahul, rahul, RAHUL", opts);
    const t = (raw: string) => r.spans.find((x) => x.raw === raw)!.token;
    expect(t("RAHUL SHARMA")).toBe(t("Rahul Sharma"));
    expect(t("Rahul")).toBe(t("Rahul Sharma"));
    expect(t("rahul")).not.toBe(t("Rahul Sharma"));
    expect(t("RAHUL")).not.toBe(t("Rahul Sharma"));
  });

  it("fix round 2: senders match exactly; a sender 'MEERA IYER' is never the victim, never 'I wrote'", () => {
    const msg = (i: number, sender: string, text: string): ChatMessage => ({ id: `m${i}`, line: i, at: `2026-11-20T21:4${i}:00+05:30`, sender, text, attachments: [], system: false });
    for (const order of ["victim first", "scammer first"] as const) {
      const lines = [msg(1, "Meera Iyer", "Who is this?"), msg(2, "MEERA IYER", "This is the bank. MEERA IYER, your account is blocked.")];
      const messages = order === "victim first" ? lines : [lines[1], lines[0]].map((m, i) => ({ ...m, id: `m${i + 1}`, line: i + 1, at: `2026-11-20T21:4${i + 1}:00+05:30` }));
      const map: TokenMap = new Map();
      const senders = ["Meera Iyer", "MEERA IYER"];
      const req = buildAiRequest({ caseId: CASEID, country: "in", messages, senders, receipts: [null], victim: "Meera Iyer", map });
      const chat = req.body.chat.split("\n");
      const senderOf = (l: string) => l.split(" | ")[2].split(":")[0];
      const me = chat.find((l) => l.includes("Who is this?"))!;
      const them = chat.find((l) => l.includes("This is the bank."))!;
      expect(senderOf(them), order).not.toBe(senderOf(me));
      expect(req.body.victimSender, order).toBe(senderOf(me));
      // the text mention "MEERA IYER" still reads as the victim
      expect(them, order).toContain(`This is the bank. ${senderOf(me)}, your account`);
      // the chronology: the victim's line is "I wrote"; the other sender's is the other person's
      const out = rulesExtract({ country: "in", chat: req.body.chat, receipt: {}, victimSender: req.body.victimSender });
      const shown = displayTimeline(out, map).events.map((e) => ({ id: e.sourceIds[0], actor: e.actor, text: eventText(e) }));
      const mine = shown.find((e) => e.text.includes("Who is this?"))!;
      const theirs = shown.find((e) => e.text.includes("This is the bank."))!;
      expect(mine.text, order).toMatch(/^I wrote: /);
      expect(theirs.actor, order).not.toBe("victim");
      expect(theirs.text, order).not.toMatch(/^I wrote/);
      expect(theirs.text, order).toMatch(/^MEERA IYER \(other person\) wrote: /);
    }
  });

  it("fix round 2: two senders differing only in case are two labels; a text mention in another case is the victim's", () => {
    const names = ["Rahul Sharma", "RAHUL SHARMA", "Meera Iyer"];
    const links = { names, senders: ["Rahul Sharma", "RAHUL SHARMA", "Meera Iyer"], victims: ["Meera Iyer"] };
    const text = "Rahul Sharma: hi\nRAHUL SHARMA: hello\nMeera Iyer: who? MEERA IYER here";
    const sendersAt = [{ start: 0, end: 12 }, { start: 17, end: 29 }, { start: 37, end: 47 }];
    const r = tokenize(text, { names, links, senders: sendersAt });
    const [a, b, me, mention] = r.spans.map((x) => x.token);
    expect(r.spans.map((x) => x.raw)).toEqual(["Rahul Sharma", "RAHUL SHARMA", "Meera Iyer", "MEERA IYER"]);
    expect(b).not.toBe(a);
    expect(mention).toBe(me);
    expect(new Set([a, b, me]).size).toBe(3);
  });

  it("fix round 1: a first name links only in the same letter case ('rathore', 'RATHORE' stay apart; 'Rathore' links)", () => {
    const links = { names: ["Rathore Singh"], senders: ["Meera Iyer"], victims: ["Meera Iyer"] };
    const opts = { names: ["Rathore Singh", "rathore", "RATHORE"], links };
    const a = tokenize("Rathore Singh called. Inspector Rathore, inspector rathore and INSPECTOR RATHORE.", opts);
    const tok = (raw: string) => a.spans.find((x) => x.raw === raw)!.token;
    expect(tok("Rathore")).toBe(tok("Rathore Singh"));
    expect(tok("rathore")).not.toBe(tok("Rathore Singh"));
    expect(tok("RATHORE")).not.toBe(tok("Rathore Singh"));
    // the first name alone first, then the full name, then its case variants
    const b = tokenize("Hello Rathore. Rathore Singh replied. rathore? RATHORE!", opts);
    const tb = (raw: string) => b.spans.find((x) => x.raw === raw)!.token;
    expect(tb("Rathore Singh")).toBe(tb("Rathore"));
    expect(tb("rathore")).not.toBe(tb("Rathore"));
    expect(tb("RATHORE")).not.toBe(tb("Rathore"));
    // across calls on one map too
    const map: TokenMap = new Map();
    const full = tokenize("Rathore Singh", { ...opts, existing: map }).spans[0].token;
    expect(tokenize("Rathore", { ...opts, existing: map }).spans[0].token).toBe(full);
    expect(tokenize("rathore", { ...opts, existing: map }).spans[0].token).not.toBe(full);
    expect(tokenize("RATHORE", { ...opts, existing: map }).spans[0].token).not.toBe(full);
  });

  it("the India receipt's OCR 'Meera lyer' is another label (a look-alike is never merged; noted as a concern)", () => {
    const { receipt, victim, label } = request("in");
    const payer = receipt?.payerName?.value ?? receipt?.payer?.value;
    if (payer && payer !== victim) expect(label(payer)).not.toBe(label(victim));
  });

  it("a first name never links onto the victim; 'Ibu Dewi' in the scammer's message is its own label", () => {
    const { req, victim, label } = request("id");
    const dewi = label(victim)!;
    expect(req.body.chat).not.toContain(`Ibu ${dewi}`);
    expect(label("Dewi")).toBeDefined();
    expect(label("Dewi")).not.toBe(dewi);
  });

  it("a first name links to its one full name only (never with links absent, never two senders, never two full names)", () => {
    const links = { names: ["Rathore Singh"], senders: ["Meera Iyer"], victims: ["Meera Iyer"] };
    const a = tokenize("Rathore Singh called. Inspector Rathore said pay.", { names: ["Rathore Singh"], links });
    expect(a.text).toBe("[NAME-1] called. Inspector [NAME-1] said pay.");
    const b = tokenize("Hello Rathore. Rathore Singh replied.", { names: ["Rathore Singh"], links });
    expect(b.text).toBe("Hello [NAME-1]. [NAME-1] replied.");
    // no links given: no linking at all
    expect(tokenize("Rathore Singh called. Inspector Rathore said pay.", { names: ["Rathore Singh"] }).text).toBe("[NAME-1] called. Inspector [NAME-2] said pay.");
    // two full names share the word: no link
    const two = { names: ["Rahul Sethi", "Rahul Verma"], senders: [], victims: [] };
    const c = tokenize("Rahul Sethi: hi\nRahul Verma: hello\nAsk Rahul", { names: two.names, links: two });
    expect(new Set(c.spans.map((x) => x.token)).size).toBe(3);
    // a sender's own name is never linked to another sender's
    const senders = { names: ["Rahul", "Rahul Sethi"], senders: ["Rahul", "Rahul Sethi"], victims: [] };
    const d = tokenize("Rahul: hi\nRahul Sethi: hello", { names: senders.names, links: senders });
    expect(new Set(d.spans.map((x) => x.token)).size).toBe(2);
  });

  it("the phone pane keeps each occurrence's own words", () => {
    const { req } = request("in");
    expect(req.chat.raws!.length).toBe([...req.body.chat.matchAll(/\[[A-Z]+-\d+\]/g)].length);
  });
});

describe("case numbers and references (M1, M2)", () => {
  it("India: the FIR number is [CASE-n] with the whole 'MCC/2026/11842' inside; the UTR is [REF-n]", () => {
    const { req, map, label } = request("in");
    const fir = label("MCC/2026/11842")!;
    expect(fir).toMatch(/^\[CASE-\d+\]$/);
    expect(req.body.chat).toContain(`FIR No. ${fir} is registered.`);
    expect(req.body.chat).not.toContain("MCC/");
    const utr = label("418297365012")!;
    expect(utr).toMatch(/^\[REF-\d+\]$/);
    expect(req.body.receipt.ref).toBe(utr);
    expect([...map.values()].some((v) => v.kind === "ACC" && v.value.includes("11842"))).toBe(false);
  });

  it("Indonesia: the receipt's reference is [REF-n]; a police report number is [CASE-n]", () => {
    const { req, receipt } = request("id");
    expect(receipt?.ref?.value).toBeTruthy();
    expect(req.body.receipt.ref).toMatch(/^\[REF-\d+\]$/);
    const lp = tokenize("Nomor laporan LP/B/2026/1120/88 sudah dibuat", { names: [] });
    expect(lp.text).toBe("Nomor laporan [CASE-1] sudah dibuat");
    expect(lp.map.get("[CASE-1]")?.value).toBe("LP/B/2026/1120/88");
  });

  it("a CASE never takes an account's token: 'FIR No. MCC/50100482916375' and the bare account stay apart (security)", () => {
    const map: TokenMap = new Map();
    const r = tokenize("FIR No. MCC/50100482916375 is filed. Now transfer to 50100482916375 today.", { names: [], existing: map });
    const kinds = r.spans.map((x) => [x.kind, x.token]);
    expect(kinds.map(([k]) => k)).toEqual(["CASE", "ACC"]);
    expect(kinds[0][1]).not.toBe(kinds[1][1]);
    expect(map.get(kinds[1][1])?.value).toBe("50100482916375");
    // in either order
    const back = tokenize("Transfer to 50100482916375. FIR No. MCC/50100482916375.", { names: [] });
    expect(back.spans.map((x) => x.kind)).toEqual(["ACC", "CASE"]);
  });

  it("the guard still holds on everything sent", () => {
    for (const c of ["in", "id"] as const) {
      const { req } = request(c);
      expect(() => assertNoRawIdentifiers(req.body.chat)).not.toThrow();
      for (const v of Object.values(req.body.receipt)) expect(() => assertNoRawIdentifiers(v as string)).not.toThrow();
    }
  });
});

describe("'Hidden here' counts follow the kinds", () => {
  it("India: one case number, no account for it; references counted as references", () => {
    const { req } = request("in");
    const by = hiddenByKind([req.body.chat, ...Object.values(req.body.receipt).map(String)]);
    expect(by.get("CASE")).toBe(1);
    expect(by.get("REF")).toBe(1);
    expect(by.get("UTR")).toBeUndefined();
    // the chat's one account (50100482916375) and nothing else
    expect(by.get("ACC")).toBe(1);
    // Meera, the scammer's sender name, Inspector Rathore and the receipt's payee: one each
    const names = new Set([...req.body.chat.matchAll(/\[NAME-\d+\]/g), ...Object.values(req.body.receipt).join(" ").matchAll(/\[NAME-\d+\]/g)].map((m) => m[0]));
    expect(by.get("NAME")).toBe(names.size);
  });

  it("each label once, whatever it repeats", () => {
    expect(Object.fromEntries(hiddenByKind(["[NAME-1] [NAME-1] [CASE-1]", "[NAME-1] [REF-2]"]))).toEqual({ NAME: 1, CASE: 1, REF: 1 });
  });
});

describe("fix round 3: one victim anchor; a sender is its raw string, exactly (property test)", () => {
  const msg = (i: number, sender: string, text: string): ChatMessage => ({ id: `m${i}`, line: i, at: `2026-11-20T21:${String(10 + i)}:00+05:30`, sender, text, attachments: [], system: false });
  const mapChars = (s: string, f: (c: string) => string) => [...s].map(f).join("");
  const bold = (c: string) => (/[A-Z]/.test(c) ? String.fromCodePoint(0x1d400 + c.charCodeAt(0) - 65) : /[a-z]/.test(c) ? String.fromCodePoint(0x1d41a + c.charCodeAt(0) - 97) : c);
  const full = (c: string) => (/[A-Za-z]/.test(c) ? String.fromCodePoint(c.charCodeAt(0) + 0xfee0) : c);
  const CYR: Record<string, string> = { a: "\u0430", e: "\u0435", o: "\u043E", i: "\u0456", K: "\u041A", M: "\u041C", I: "\u0406", R: "\u0420" };
  /** Every sender spelling of the victim's name that is not exactly hers. */
  const variants = (v: string): Array<[string, string]> => {
    const out: Array<[string, string]> = [
      ["upper", v.toUpperCase()],
      ["lower", v.toLowerCase()],
      ["double space", v.replace(" ", "  ")],
      ["NBSP", v.replace(" ", "\u00A0")],
      ["thin space", v.replace(" ", "\u2009")],
      ["narrow NBSP", v.replace(" ", "\u202F")],
      ["ideographic space", v.replace(" ", "\u3000")],
      ["space before the surname twice, then NBSP", v.replace(" ", " \u00A0")],
      ["math bold", mapChars(v, bold)],
      ["fullwidth", mapChars(v, full)],
      ["Cyrillic", v.replace(/[aeoiKMIR]/, (c) => CYR[c])],
    ];
    if (v.includes("K")) out.push(["Kelvin", v.replace("K", "\u212A")], ["Kelvin upper", v.toUpperCase().replace("K", "\u212A")]);
    return out.filter(([, x]) => x !== v);
  };

  for (const victim of ["Meera Iyer", "Kiran Rao"]) {
    for (const [kind, fake] of variants(victim)) {
      it(`${victim} vs a sender "${kind}": never the anchor, always the other person, payer = anchor, scammer a suspect`, () => {
        for (const order of ["victim first", "scammer first"] as const) {
          for (const withVictimLines of [true, false]) {
            for (const receipt of ["caps payer", "none"] as const) {
              const at = `${victim} / ${kind} / ${order} / victim lines ${withVictimLines} / receipt ${receipt}`;
              const scam = [msg(1, fake, `This is the bank. ${victim.toUpperCase()}, pay Rs 5000 to 9876543210@ybl now`), msg(2, fake, "Hurry, the account closes today")];
              const mine = [msg(3, victim, "Who is this? I paid already")];
              const lines = !withVictimLines ? scam : order === "victim first" ? [...mine, ...scam] : [...scam, ...mine];
              const messages = lines.map((m, i) => ({ ...m, id: `m${i + 1}`, line: i + 1, at: `2026-11-20T21:${String(10 + i)}:00+05:30` }));
              const receipts = receipt === "caps payer" ? [{ payerName: { value: victim.toUpperCase(), confidence: 0.9 }, payer: { value: victim.toUpperCase(), confidence: 0.9 } }] : [null];
              const map: TokenMap = new Map();
              const req = buildAiRequest({ caseId: CASEID, country: "in", messages, senders: [victim, fake], receipts: receipts as never, victim, map });
              const anchor = [...map].find(([, v]) => v.kind === "NAME" && v.value === victim)?.[0];
              expect(anchor, at).toBeDefined();
              expect(req.body.victimSender, at).toBe(anchor);
              // no sender string but the victim's exact one is the anchor
              const parsed = parseChatLines(req.body.chat);
              for (const l of parsed) {
                const sentBy = messages.find((m) => m.id === l.id)!.sender;
                if (sentBy === victim) expect(l.sender, at).toBe(anchor);
                else expect(l.sender, at).not.toBe(anchor);
              }
              const scammer = parsed.find((l) => messages.find((m) => m.id === l.id)!.sender === fake)!.sender;
              // its own token, with its own raw string (the parser trims sender names, so none ends in a space)
              expect(map.get(scammer)?.value, at).toBe(fake);
              // the scammer's capitalised mention of her name is hers
              expect(req.body.chat, at).toContain(`This is the bank. ${anchor}, pay`);
              // the receipt's payer is always the anchor
              if (receipt === "caps payer") {
                expect(req.body.receipt.payerName, at).toBe(anchor);
                expect(req.body.receipt.payer, at).toBe(anchor);
              }
              // the chronology: every line of that sender is the other person's
              const input = { country: "in" as const, chat: req.body.chat, receipt: req.body.receipt, victimSender: req.body.victimSender };
              const out = rulesExtract(input);
              const shown = displayTimeline(out, map).events.map((e) => ({ id: e.sourceIds[0], actor: e.actor, text: eventText(e) }));
              for (const e of shown) {
                const from = messages.find((m) => m.id === e.id)?.sender;
                if (from === fake) {
                  expect(e.actor, at).not.toBe("victim");
                  expect(e.text, at).toMatch(/ \(other person\) wrote: “|^The other person wrote: “/);
                  expect(e.text, at).not.toMatch(/^I wrote/);
                }
                if (from === victim) expect(e.text, at).toMatch(/^I wrote: /);
              }
              // the scammer stays a suspect: never excluded as the victim's own. (The rules list a sender's name only
              // once the victim's own line is in the sent chat, whoever the victim is: see the report's concerns.)
              expect(suspectPolicy(parsed, input).exclude.has(scammer), at).toBe(false);
              if (withVictimLines) expect(out.suspects.map((x) => x.token), at).toContain(scammer);
              expect(out.suspects.map((x) => x.token), at).toContain([...map].find(([, v]) => v.value === "9876543210@ybl")?.[0]);
            }
          }
        }
      });
    }
  }

  it("two distinct sender strings are two people; without a picked victim nothing is the anchor", () => {
    const map: TokenMap = new Map();
    const messages = [msg(1, "Rahul Sharma", "hi"), msg(2, "RAHUL SHARMA", "hello"), msg(3, "Rahul  Sharma", "hey")];
    const req = buildAiRequest({ caseId: CASEID, country: "in", messages, senders: ["Rahul Sharma", "RAHUL SHARMA", "Rahul  Sharma"], receipts: [null], map });
    const senders = parseChatLines(req.body.chat).map((l) => l.sender);
    expect(new Set(senders).size).toBe(3);
    expect(req.body.victimSender).toBeUndefined();
  });
});

describe("fix round 4: the anchor is the picked string's own kind; sender fields never merge", () => {
  const msg = (i: number, sender: string, text: string): ChatMessage => ({ id: `m${i}`, line: i, at: `2026-11-20T21:${String(10 + i)}:00+05:30`, sender, text, attachments: [], system: false });
  const renumber = (ms: ChatMessage[]) => ms.map((m, i) => ({ ...m, id: `m${i + 1}`, line: i + 1, at: `2026-11-20T21:${String(10 + i)}:00+05:30` }));
  const senderOf = (ms: ChatMessage[], id: string) => ms.find((m) => m.id === id)!.sender;
  /** buildAiRequest, then the rules' chronology and suspects as the report shows them. */
  function build(messages: ChatMessage[], senders: string[], victim: string | undefined, receipt: unknown, map: TokenMap = new Map()) {
    const req = buildAiRequest({ caseId: CASEID, country: "in", messages, senders, receipts: [receipt as never], victim, map });
    const parsed = parseChatLines(req.body.chat);
    const input = { country: "in" as const, chat: req.body.chat, receipt: req.body.receipt, victimSender: req.body.victimSender };
    const out = rulesExtract(input);
    const shown = displayTimeline(out, map).events.map((e) => ({ id: e.sourceIds[0], actor: e.actor, text: eventText(e) }));
    return { req, map, parsed, input, out, shown, suspects: out.suspects.map((s) => s.token), exclude: suspectPolicy(parsed, input).exclude };
  }

  // the victim's sender name is her phone number; the scammer's is the same digits written another way (WhatsApp shows
  // an unsaved contact as its number), so a digit key would make them one person
  const PHONE = "+91 99887 76655";
  const SAME_DIGITS: Array<[string, string]> = [
    ["no spaces", "+919988776655"],
    ["other grouping", "+91 9988 776655"],
    ["hyphens", "+91-99887-76655"],
    ["no country code", "99887 76655"],
    ["bare digits", "9988776655"],
    ["double space", "+91 99887  76655"],
    ["NBSP", "+91 99887\u00A076655"],
    ["with a name in the field", "Rahul 99887 76655"],
  ];
  for (const [kind, fake] of SAME_DIGITS) {
    it(`a phone-number victim "${PHONE}" vs a sender "${kind}": the anchor is her PH; the other sender is never her`, () => {
      for (const order of ["victim first", "scammer first"] as const) {
        for (const withVictimLines of [true, false]) {
          for (const receipt of ["receipt", "none"] as const) {
            const at = `${kind} / ${order} / victim lines ${withVictimLines} / ${receipt}`;
            const scam = [msg(1, fake, "This is the bank. Your number +91 9988776655 is blocked, pay Rs 5000 to 9876543210@ybl now"), msg(2, fake, "Hurry, the account closes today")];
            const mine = [msg(3, PHONE, "Who is this? I paid already")];
            const messages = renumber(!withVictimLines ? scam : order === "victim first" ? [...mine, ...scam] : [...scam, ...mine]);
            const rc = receipt === "receipt" ? { payerName: { value: "MEERA IYER", confidence: 0.9 }, payer: { value: "MEERA IYER", confidence: 0.9 } } : null;
            const { req, map, parsed, input, shown, suspects, exclude } = build(messages, [PHONE, fake], PHONE, rc);
            // the anchor is the picked string's own kind and value, and it is the victim's sender
            const anchor = [...map].find(([, v]) => v.value === PHONE)?.[0];
            expect(map.get(anchor!), at).toEqual({ kind: "PH", value: PHONE });
            expect(req.body.victimSender, at).toBe(anchor);
            for (const l of parsed) {
              if (senderOf(messages, l.id) === PHONE) expect(l.sender, at).toBe(anchor);
              // never the anchor, not even as part of the field: no digit key from a sender field
              else expect(l.sender.includes(anchor!), at).toBe(false);
            }
            const scammer = parsed.find((l) => senderOf(messages, l.id) === fake)!.sender;
            // every sender field is one token of its own, valued as its own raw string (U3: even "Rahul 99887 76655")
            expect(scammer, at).toMatch(/^\[[A-Z]+-\d+\]$/);
            expect(map.get(scammer)?.value, at).toBe(fake);
            // her number in the text is still hers, by its digits (text only)
            expect(req.body.chat, at).toContain(`Your number ${anchor} is blocked`);
            if (rc) {
              expect(req.body.receipt.payer, at).toBe(anchor);
              expect(req.body.receipt.payerName, at).toBe(anchor);
            }
            for (const e of shown) {
              const from = messages.find((m) => m.id === e.id)?.sender;
              if (from === fake) {
                expect(e.actor, at).not.toBe("victim");
                expect(e.text, at).toMatch(/ \(other person\) wrote: “|^The other person wrote: “/);
              }
              if (from === PHONE) expect(e.text, at).toMatch(/^I wrote: /);
            }
            // her own number is excluded and never a suspect; the scammer is never excluded
            expect(exclude.has(anchor!), at).toBe(true);
            expect(suspects, at).not.toContain(anchor);
            expect(exclude.has(scammer), at).toBe(false);
            if (withVictimLines) expect(suspects, at).toContain(scammer);
            expect(suspects, at).toContain([...map].find(([, v]) => v.value === "9876543210@ybl")?.[0]);
            expect(input.victimSender, at).toBe(anchor);
          }
        }
      }
    });
  }

  it("a picked sender with no detection, or none that covers it whole, is a NAME anchor on its own field", () => {
    for (const victim of ["\u{1F338}", "Ibu \u{1F338}", "Meera 98765 43210"]) {
      for (const order of ["victim first", "scammer first"] as const) {
        const scam = msg(1, "Bank Officer", "Pay Rs 5000 to 9876543210@ybl now");
        const mine = msg(2, victim, "Who is this? I paid already");
        const messages = renumber(order === "victim first" ? [mine, scam] : [scam, mine]);
        const { req, map, parsed, shown, exclude } = build(messages, ["Bank Officer", victim], victim, null);
        const at = `${victim} / ${order}`;
        const anchor = req.body.victimSender!;
        expect(map.get(anchor), at).toEqual({ kind: "NAME", value: victim });
        expect(parsed.find((l) => senderOf(messages, l.id) === victim)?.sender, at).toBe(anchor);
        expect(parsed.find((l) => senderOf(messages, l.id) === "Bank Officer")?.sender, at).not.toBe(anchor);
        expect(shown.find((e) => senderOf(messages, e.id) === victim)?.text, at).toMatch(/^I wrote: /);
        expect(shown.find((e) => senderOf(messages, e.id) === "Bank Officer")?.text, at).toMatch(/ \(other person\) wrote: “/);
        expect(exclude.has(anchor), at).toBe(true);
        assertNoRawIdentifiers(req.body.chat);
      }
    }
  });

  it("U3: a sender field no single detection covers whole is ONE NAME token valued as the raw field; its digits never go raw", () => {
    const odd = ["Rahul 98765 43210", "+91 99887 76655 (Bank)", "\u{1F3E6}", "Bank Alerts 9876543210"];
    for (const victim of [undefined, "Meera Iyer", ...odd]) {
      for (const order of ["victim first", "scammer first"] as const) {
        const scam = odd.map((s, i) => msg(i + 1, s, "Pay Rs 5000 to 9876543210@ybl now"));
        const mine = msg(9, "Meera Iyer", "Who is this? I paid already");
        const messages = renumber(order === "victim first" ? [mine, ...scam] : [...scam, mine]);
        const at = `${victim ?? "no pick"} / ${order}`;
        const { req, map, parsed, shown, exclude } = build(messages, [...odd, "Meera Iyer"], victim, null);
        for (const s of odd) {
          const t = parsed.find((l) => senderOf(messages, l.id) === s)!.sender;
          expect(t, `${at} / ${s}`).toMatch(/^\[NAME-\d+\]$/);
          expect(map.get(t), `${at} / ${s}`).toEqual({ kind: "NAME", value: s });
          // it reads back as the whole field (a symbol alone is no name to quote: "The other person", as before U3)
          const other = /\p{L}/u.test(s) ? new RegExp(`^${s.replace(/[()+]/g, "\\$&")} \\(other person\\) wrote: “`, "u") : /^The other person wrote: “/;
          expect(shown.find((e) => senderOf(messages, e.id) === s)?.text, `${at} / ${s}`).toMatch(victim === s ? /^I wrote: / : other);
          if (s !== victim) expect(exclude.has(t), `${at} / ${s}`).toBe(false);
        }
        // four distinct strings, four people
        expect(new Set(parsed.filter((l) => odd.includes(senderOf(messages, l.id))).map((l) => l.sender)).size, at).toBe(odd.length);
        if (victim) expect(req.body.victimSender, at).toBe([...map].find(([, v]) => v.value === victim)?.[0]);
        assertNoRawIdentifiers(req.body.chat);
      }
    }
  });

  it("U3 fix 1: a first name in text never links onto a field-only NAME sender ('Rahul' next to 'Rahul 98765 43210')", () => {
    const field = "Rahul 98765 43210";
    for (const order of ["scammer first", "victim first"] as const) {
      const scam = msg(1, field, "This is Rahul from bank. Pay Rs 5000 to 9876543210@ybl now");
      const mine = msg(2, "Meera Iyer", "Ok Rahul, I paid Rs 5000");
      const messages = renumber(order === "scammer first" ? [scam, mine] : [mine, scam]);
      const { req, map, parsed, shown } = build(messages, [field, "Meera Iyer"], "Meera Iyer", null);
      const at = order;
      const sender = parsed.find((l) => senderOf(messages, l.id) === field)!.sender;
      expect(map.get(sender), at).toEqual({ kind: "NAME", value: field });
      // the text "Rahul" has its own label, never the sender's, and reads back as "Rahul"
      const rahul = [...map].find(([, v]) => v.value === "Rahul")?.[0];
      expect(rahul, at).toBeDefined();
      expect(rahul, at).not.toBe(sender);
      expect(req.body.chat.split(sender).length - 1, at).toBe(1); // the sender field only
      const line = (s: string) => shown.find((e) => senderOf(messages, e.id) === s)!.text;
      // the sender line names the whole field; its quote is what the scammer wrote, without the field's number
      expect(line(field).slice(field.length), at).not.toContain("98765 43210")
      expect(line(field), at).toMatch(/^Rahul 98765 43210 \(other person\) wrote: “This is Rahul from bank\. /);
      expect(line("Meera Iyer"), at).toBe("I wrote: “Ok Rahul, I paid Rs 5000”");
    }
  });

  it("U3 fix 1: first-name linking to a whole detected name still works ('Rahul' -> sender 'Rahul Sharma'); a field-only name still counts as a second full name", () => {
    const messages = renumber([msg(1, "Rahul Sharma", "This is Rahul from bank. Pay Rs 5000 to 9876543210@ybl now"), msg(2, "Meera Iyer", "Ok Rahul, I paid Rs 5000")]);
    const { map, parsed, shown } = build(messages, ["Rahul Sharma", "Meera Iyer"], "Meera Iyer", null);
    const sender = parsed.find((l) => senderOf(messages, l.id) === "Rahul Sharma")!.sender;
    expect([...map].filter(([, v]) => v.value === "Rahul")).toEqual([]);
    expect(shown.find((e) => senderOf(messages, e.id) === "Meera Iyer")!.text).toBe("I wrote: “Ok Rahul Sharma, I paid Rs 5000”");
    expect(map.get(sender)?.value).toBe("Rahul Sharma");
    // "Rahul Sharma" and "Rahul 98765 43210" both start with "Rahul": no link at all
    const both = renumber([msg(1, "Rahul Sharma", "hi"), msg(2, "Rahul 98765 43210", "hello"), msg(3, "Meera Iyer", "Ok Rahul")]);
    const r = build(both, ["Rahul Sharma", "Rahul 98765 43210", "Meera Iyer"], "Meera Iyer", null);
    expect(r.shown.find((e) => senderOf(both, e.id) === "Meera Iyer")!.text).toBe("I wrote: “Ok Rahul”");
  });

  // U3 fix 1 (ruling): a link target is a full name of letters (any script), spaces, apostrophes, hyphens and dots
  // what the victim's line reads back as: restored from its tokens (before the chronology's quote filter, which would
  // hide an emoji or turn a curly apostrophe into a space), and as the chronology shows it
  const quoted = (sender: string, mine: string) => {
    const messages = renumber([msg(1, sender, "Pay Rs 5000 to 9876543210@ybl now"), msg(2, "Meera Iyer", mine)]);
    const r = build(messages, [sender, "Meera Iyer"], "Meera Iyer", null);
    const line = r.parsed.find((l) => senderOf(messages, l.id) === "Meera Iyer")!;
    const shown = r.shown.find((e) => senderOf(messages, e.id) === "Meera Iyer")!.text;
    return { text: detokenize(line.text, r.map), shown };
  };
  it("U3 fix 1: 'Ok Rahul' next to the sender 'Rahul (HDFC)' reads back word for word", () => {
    expect(quoted("Rahul (HDFC)", "Ok Rahul")).toEqual({ text: "Ok Rahul", shown: "I wrote: “Ok Rahul”" });
  });
  it("U3 fix 1: 'Ok Rahul' next to the sender 'Rahul \u{1F3E6}' reads back word for word", () => {
    expect(quoted("Rahul \u{1F3E6}", "Ok Rahul")).toEqual({ text: "Ok Rahul", shown: "I wrote: “Ok Rahul”" });
  });
  it("U3 fix 1: the control 'Rahul' -> 'Rahul Sharma' still links", () => {
    expect(quoted("Rahul Sharma", "Ok Rahul")).toEqual({ text: "Ok Rahul Sharma", shown: "I wrote: “Ok Rahul Sharma”" });
    // a decorated name still counts as a second full name that shares the word: no link at all
    for (const other of ["Rahul (HDFC)", "Rahul \u{1F3E6}"]) {
      const messages = renumber([msg(1, "Rahul Sharma", "hi"), msg(2, other, "hello"), msg(3, "Meera Iyer", "Ok Rahul")]);
      const r = build(messages, ["Rahul Sharma", other, "Meera Iyer"], "Meera Iyer", null);
      expect(detokenize(r.parsed.find((l) => l.id === "m3")!.text, r.map), other).toBe("Ok Rahul");
    }
  });
  it("U3 fix 1: names with other scripts, an apostrophe, a hyphen or a dot still link", () => {
    for (const [full, first] of [["Merlyn D'Souza", "Merlyn"], ["Merlyn D\u2019Souza", "Merlyn"], ["Siti Nur-Aini", "Siti"], ["Anil K. Rao", "Anil"], ["राहुल शर्मा", "राहुल"], ["José Peña", "José"]]) {
      expect(quoted(full, `Ok ${first}`).text, full).toBe(`Ok ${full}`);
    }
  });

  it("U3: a token map saved before U3 (round-4 'part' tokens) still loads and reads back; its part tokens are no whole sender's", () => {
    const both = "Rahul Sharma 98765 43210";
    const saved: TokenMap = new Map([
      ["[NAME-1]", { kind: "NAME", value: "Rahul Sharma", part: both }],
      ["[PH-1]", { kind: "PH", value: "98765 43210", part: both }],
      ["[NAME-2]", { kind: "NAME", value: "Meera Iyer" }],
    ] as never);
    expect(detokenize("[NAME-1] [PH-1]: hi", saved)).toBe(`${both}: hi`);
    const messages = renumber([msg(1, both, "Pay Rs 5000 to 9876543210@ybl now"), msg(2, "Rahul Sharma", "who?"), msg(3, "Meera Iyer", "I paid")]);
    const { parsed, map } = build(messages, [both, "Rahul Sharma", "Meera Iyer"], "Meera Iyer", null, saved);
    const field = (s: string) => parsed.find((l) => senderOf(messages, l.id) === s)!.sender;
    expect(field("Meera Iyer")).toBe("[NAME-2]");
    expect(field("Rahul Sharma")).not.toBe("[NAME-1]");
    expect(map.get(field("Rahul Sharma"))?.value).toBe("Rahul Sharma");
    expect(map.get(field(both))).toEqual({ kind: "NAME", value: both });
    expect(new Set([field(both), field("Rahul Sharma"), field("Meera Iyer")]).size).toBe(3);
  });

  it("a sender with a name and a number and a sender with only that name are two people, in both orders, across calls", () => {
    const both = "Rahul Sharma 98765 43210";
    for (const victim of ["Meera Iyer", undefined]) {
      for (const order of ["partial first", "whole first"] as const) {
        const lines = [msg(1, both, "This is the bank. Pay Rs 5000 to 9876543210@ybl now"), msg(2, "Rahul Sharma", "who?")];
        const messages = renumber([...(order === "partial first" ? lines : [...lines].reverse()), msg(3, "Meera Iyer", "I paid")]);
        const senders = [both, "Rahul Sharma", "Meera Iyer"];
        const map: TokenMap = new Map();
        const first = build(messages, senders, victim, null, map);
        const at = `${victim ?? "no pick"} / ${order}`;
        const field = (s: string) => first.parsed.find((l) => senderOf(messages, l.id) === s)!.sender;
        const whole = field("Rahul Sharma");
        expect(whole, at).toMatch(/^\[NAME-\d+\]$/);
        expect(map.get(whole)?.value, at).toBe("Rahul Sharma");
        // the other sender is ONE token of its own, valued as its whole raw field (U3: a field never splits)
        expect(field(both), at).toMatch(/^\[NAME-\d+\]$/);
        expect(field(both), at).not.toBe(whole);
        expect(map.get(field(both)), at).toEqual({ kind: "NAME", value: both });
        // the same chat with the same map: the same tokens
        const size = map.size;
        expect(build(messages, senders, victim, null, map).req.body.chat, at).toBe(first.req.body.chat);
        expect(map.size, at).toBe(size);
      }
    }
  });
});
