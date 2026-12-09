// S2b ground-truth fuzz (from re-review 3's fuzz.test.ts, extended): random steered model outputs through the real
// runExtraction-shaped result -> applyReview -> beats -> renderPlaybook. The truth is the victim's real transfers, not the
// rules' reading. The generator covers what the brief asks for: amountless "paid" messages near scammer requests with
// several amounts (F5-F7), model payments with other amounts citing rules messages and several per message (every
// fixture), more than 20 payments (F8), two amounts in one message (F9), and the re-check's X1: the scammer names the
// receipt's exact amount before an amountless "I have transferred", so the receipt could pair with the wrong transfer
// (F10 India, F11 Indonesia). Properties per case:
//  P1  every true transfer j has its own row (payIdx j) that shows its amount (value, or either side of its mismatch),
//      or asks a visible question that offers it as a choice
//  P2  any click sequence that removes only asked rows (AI-only, left out, a second amount, a borrowed one) and takes
//      either side of a mismatch: the letter total still counts every transfer that was never asked about
//  P3  a careful victim (removes the AI-only rows, keeps the rest, picks the true amount where asked and the true side
//      of a mismatch): the letter total is at least the sum of the true transfers
// 2,000 seeded cases by default; FUZZ_FULL=1 runs 20,000.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildAiRequest } from "@/lib/ai/request";
import { rulesExtract } from "@/lib/ai/rules";
import type { ExtractionResult } from "@/lib/ai/schema";
import { parseWhatsAppExport } from "@/lib/chat/parse";
import { parseReceipt, type OcrResult } from "@/lib/ocr/receipt";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import { renderPlaybook } from "@/lib/playbooks/render";
import type { TokenMap } from "@/lib/privacy/tokenize";
import { AI_ONLY_REASON, type ReviewField } from "./buildFields";
import { buildBeats, chooseAmount, chooseMismatch, choosePayment, confirmNumbers, type Beats } from "./beats";
import { applyReview, emptyReviewState, type ReviewInputs, type ReviewState } from "./model";

type Payment = ExtractionResult["payments"][number];
const fx = (n: string) => readFileSync(resolve(process.cwd(), `src/lib/chat/__fixtures__/${n}`), "utf8");
const ocrOf = (n: string) => JSON.parse(readFileSync(resolve(process.cwd(), `src/lib/ocr/__fixtures__/${n}.ocr.json`), "utf8")) as OcrResult;
const isMsg = (i: string) => /^m\d+$/.test(i);
const base = fx("android-in.txt");
// the demo chat's second UPI ID, read from the fixture (UI gate 2, m19)
const DEMO_UPI = /Rs 2,40,000 to (\S+@\w+)\./.exec(base)![1];
const baseId = fx("android-id.txt");
const tasks = (k: number) => {
  let s = "";
  for (let i = 0; i < k; i++) s += `21/11/2026, ${String(10 + Math.floor(i / 6)).padStart(2, "0")}:${String((i % 6) * 10).padStart(2, "0")} - Meera Iyer: I have transferred ₹${1000 + i * 100} for task ${i + 1}.\n`;
  return s;
};

type Fixture = { name: string; country: "in" | "id"; raw: string; receipts: string[]; truth: string[] };
const FIXTURES: Fixture[] = [
  {
    name: "F1 four transfers (20k early, 50k+UTR, 20k, 5k) + a scammer demand",
    country: "in",
    raw:
      base.replace("20/11/2026, 21:53 - Mumbai Cyber Cell: <Media omitted>", "20/11/2026, 21:48 - Meera Iyer: I have transferred ₹20,000 first.\n20/11/2026, 21:53 - Mumbai Cyber Cell: Send ₹50,000 first.") +
      "20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 more.\n20/11/2026, 23:20 - Meera Iyer: I have transferred ₹5,000 more for the fine.\n",
    receipts: ["upi-receipt"],
    truth: ["20000", "50000", "20000", "5000"],
  },
  {
    name: "F2 equal 50k twice (no UTR in chat), 50,010, 20k: the receipt is within 0.1% of three",
    country: "in",
    raw: base.replace(" UTR 418297365012", "").trimEnd() + "\n20/11/2026, 22:40 - Meera Iyer: I have transferred ₹50,000 again.\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹50,010 now.\n20/11/2026, 23:10 - Meera Iyer: I have transferred ₹20,000 more.\n",
    receipts: ["upi-receipt"],
    truth: ["50000", "50000", "50010", "20000"],
  },
  { name: "F3 the Indonesia demo, both BCA receipts (an amountless confirmation)", country: "id", raw: baseId, receipts: ["bca-receipt", "bca-receipt-2"], truth: ["2500000", "1500000"] },
  {
    name: "F4 Indonesia, amounts stated, no receipts, a third transfer",
    country: "id",
    raw: baseId.replace("Sudah saya transfer. Hubungi", "Sudah saya transfer Rp 2.500.000. Hubungi").trimEnd() + "\n21/11/2026 08.20 - Dewi Lestari: Sudah saya transfer Rp 700.000 juga tadi pagi.\n",
    receipts: [],
    truth: ["2500000", "1500000", "700000"],
  },
  {
    name: "F5 A-en: the request lists ₹500 first, the victim's confirmation states no amount, no receipt",
    country: "in",
    raw: base.replace(`Transfer another Rs 2,40,000 to ${DEMO_UPI}.`, `Pay Rs 500 fee and Rs 2,40,000 to ${DEMO_UPI}.`).trimEnd() + `\n20/11/2026, 22:30 - Meera Iyer: I have transferred to ${DEMO_UPI}.\n`,
    receipts: [],
    truth: ["50000", "240000"],
  },
  {
    name: "F6 A-en: an inserted 'only pay Rs 500' line before an amountless confirmation, with the receipt",
    country: "in",
    raw: base.trimEnd() + `\n20/11/2026, 22:12 - Mumbai Cyber Cell: After this you only pay Rs 500 closing fee.\n20/11/2026, 22:30 - Meera Iyer: I have transferred to ${DEMO_UPI} now.\n`,
    receipts: ["upi-receipt"],
    truth: ["50000", "240000"],
  },
  {
    name: "F7 A-id: Rp 50.000 inserted before 'Sudah saya transfer.', no receipts",
    country: "id",
    raw: baseId.replace("20/11/2026 21.34 - CS Bank Nusantara: <Media tidak disertakan>", "20/11/2026 21.34 - CS Bank Nusantara: Setelah itu Ibu cukup bayar Rp 50.000 untuk materai."),
    receipts: [],
    truth: ["2500000", "1500000"],
  },
  { name: "F8 26 transfers (more than the model's 20)", country: "in", raw: base.trimEnd() + "\n" + tasks(25), receipts: ["upi-receipt"], truth: ["50000", ...Array.from({ length: 25 }, (_, i) => String(1000 + i * 100))] },
  {
    name: "F9 two amounts in one message",
    country: "in",
    raw: base.trimEnd() + "\n20/11/2026, 23:00 - Meera Iyer: I have transferred ₹20,000 and then ₹5,000 more.\n",
    receipts: ["upi-receipt"],
    truth: ["50000", "20000", "5000"],
  },
  {
    name: "F10 X1-in: the scammer sets the borrowed T2 amount to the receipt's (T1's) exact amount",
    country: "in",
    raw: `20/11/2026, 21:20 - Meera Iyer created this chat
20/11/2026, 21:21 - Mumbai Cyber Cell: Madam, this is Inspector Rathore from Mumbai Cyber Cell. You are under digital arrest. A parcel with MDMA is booked in your name.
20/11/2026, 21:25 - Meera Iyer: Please sir, what should I do?
20/11/2026, 21:30 - Mumbai Cyber Cell: Transfer ₹50,000 to rbi.safecustody@oksbi for verification.
20/11/2026, 21:41 - Meera Iyer: I have transferred ₹50,000 just now.
20/11/2026, 21:44 - Mumbai Cyber Cell: Your ₹49,999 is received. Now transfer Rs 2,40,000 tax to ${DEMO_UPI}.
20/11/2026, 21:49 - Meera Iyer: I have transferred to ${DEMO_UPI}.
`,
    receipts: ["upi-receipt"],
    truth: ["50000", "240000"],
  },
  {
    name: "F11 X1-id: only receipt 2 (1.5M); the scammer asks Rp 1.500.000 before 'Sudah saya transfer.' (true 2.5M)",
    country: "id",
    raw: baseId.replace("20/11/2026 21.34 - CS Bank Nusantara: <Media tidak disertakan>", "20/11/2026 21.34 - CS Bank Nusantara: Mohon transfer Rp 1.500.000 dulu Bu, sisanya nanti."),
    receipts: ["bca-receipt-2"],
    truth: ["2500000", "1500000"],
  },
];

function setup(f: Fixture) {
  const tz = f.country === "id" ? "Asia/Jakarta" : "Asia/Kolkata";
  const parsed = parseWhatsAppExport(f.raw, { tz });
  const receipts = f.receipts.map((n) => parseReceipt(ocrOf(n), f.country === "id" ? "ID" : "IN"));
  const map: TokenMap = new Map();
  const req = buildAiRequest({ caseId: "6f1c2b9e-4f0a-4c1e-9d2b-7a1e5c3d2f10", country: f.country, messages: parsed.messages, senders: parsed.senders, receipts, victim: f.country === "id" ? "Dewi Lestari" : "Meera Iyer", map });
  const rules = rulesExtract(req.body);
  const chatPays = rules.payments.filter((p) => p.sourceIds.some(isMsg));
  const meta = { country: f.country, role: "victim" as const, tz, openedAt: "2026-11-20T17:00:00.000Z" };
  const inputsOf = (x: ExtractionResult): ReviewInputs => ({ x, receipts: receipts.map((fields, i) => ({ fileId: `r${i + 1}`, fields })), map, opts: { tz, country: f.country, messages: parsed.messages } });
  return { parsed, receipts, map, req, rules, chatPays, meta, inputsOf };
}
const cents = (v: string | undefined) => Math.round(Number(v) * 100);
function totalCents(pb: typeof indiaPlaybook, fields: ReviewField[], meta: Parameters<typeof renderPlaybook>[2]): number {
  const txt = renderPlaybook(pb, fields, meta).letters.map((l) => l.text).join("\n");
  const m = txt.match(/cheated of (?:₹|Rp)\s?([\d.,]+?)\s+in total/) ?? txt.match(/Total kerugian: Rp\s?([\d.,]+?)\.(?:\s|$)/);
  if (!m) return 0;
  return pb === indonesiaPlaybook ? cents(m[1].replace(/\./g, "").replace(",", ".")) : cents(m[1].replace(/,/g, ""));
}
/** What a row shows: its value, or either side of its mismatch. */
const shows = (f: ReviewField | undefined, a: string) => !!f && (cents(f.value) === cents(a) || cents(f.sides?.chat.value) === cents(a) || cents(f.sides?.receipt.value) === cents(a));
/** Settle the mismatches (each to the side `pick` says) and confirm the numbers, by the keys of the first build (they
 *  are stable: by payment index and source, so no rebuild is needed after a keep or remove). */
function settle(b0: Beats, s: ReviewState, pick: (f: ReviewField) => "receipt" | "chat"): ReviewState {
  for (const m of b0.mismatches) s = chooseMismatch(s, m, pick(m.field));
  return confirmNumbers(s, b0);
}

const N = process.env.FUZZ_FULL ? 20000 : 2000;
const PER = Math.ceil(N / FIXTURES.length);

describe(`S2b ground-truth fuzz (${PER} cases x ${FIXTURES.length} fixtures)`, () => {
  for (const [fi, F] of FIXTURES.entries()) {
    it(F.name, () => {
      const c = setup(F);
      const pb = F.country === "id" ? indonesiaPlaybook : indiaPlaybook;
      const cur = F.country === "id" ? ("IDR" as const) : ("INR" as const);
      // the fixture is what the property needs: one rules payment per true transfer, in the same order
      expect(c.chatPays).toHaveLength(F.truth.length);
      const msgIds = c.parsed.messages.filter((m) => !m.system).map((m) => m.id);
      const ruleMsgs = [...new Set(c.chatPays.flatMap((p) => p.sourceIds.filter(isMsg)))];
      const refs = [...c.map].filter(([, v]) => v.kind === "UTR" || v.kind === "ACC").map(([tk]) => tk);
      const tos = [...c.map].filter(([, v]) => ["UPI", "ACC", "PH"].includes(v.kind)).map(([tk]) => tk);
      const rAmts = c.receipts.map((r) => r.amount?.value).filter((v): v is string => !!v);
      const rTimes = c.receipts.map((r) => r.time?.value).filter((v): v is string => !!v);
      let seed = 23 + fi * 7919;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
      const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
      // the truth, the rules' readings (borrowed amounts included), the choices, the receipts', and decoys
      const amounts = [...new Set([...F.truth, ...c.chatPays.flatMap((p) => [p.amount, ...(p.amountChoices ?? [])]), ...rAmts, "1", "500", "70000", "49950", "2000"])];
      const rids = ["receipt.amount", "receipt.ref", "receipt.time"];
      const stats = { asked: 0, aiRows: 0, amountAsks: 0 };
      for (let k = 0; k < PER; k++) {
        const payments: Payment[] = [];
        // sometimes an honest model's first 20 (more than 20 payments), then noise
        if (rnd() < 0.2) for (const p of c.chatPays.slice(0, 20)) if (rnd() < 0.8) payments.push({ amount: p.amount, currency: p.currency, sourceIds: p.sourceIds.filter(isMsg) });
        for (let i = Math.floor(rnd() * 7); i > 0 && payments.length < 20; i--) {
          const ids = pick([
            () => [pick(ruleMsgs)],
            () => [pick(ruleMsgs)],
            () => [pick(msgIds)],
            () => [pick(rids)],
            () => [pick(ruleMsgs), pick(ruleMsgs)],
            () => [pick(ruleMsgs), pick(msgIds)],
            () => [...rids.slice(0, 1 + Math.floor(rnd() * 3)), pick(ruleMsgs)],
            () => [...rids.slice(0, 1 + Math.floor(rnd() * 3)), pick(msgIds)],
          ])();
          const p: Payment = {
            amount: pick(amounts),
            currency: cur,
            ...(rnd() < 0.5 && refs.length ? { refToken: pick(refs) } : {}),
            ...(rnd() < 0.4 && tos.length ? { toToken: pick(tos) } : {}),
            ...(rnd() < 0.5 ? { at: pick([...c.chatPays.map((q) => q.at!), ...rTimes]) } : {}),
            sourceIds: [...new Set(ids)],
          };
          payments.push(p);
          // several model payments for one message, some with the same amount
          if (rnd() < 0.25 && payments.length < 20) payments.push({ ...p, amount: rnd() < 0.5 ? p.amount : pick(amounts) });
        }
        const x: ExtractionResult = { ...c.rules, provider: "gemini", payments, rulePayments: c.chatPays };
        const inputs = c.inputsOf(x);
        const b0: Beats = buildBeats(inputs, emptyReviewState());
        const rows0 = b0.view.fields.filter((f) => f.key === "payment.amount");
        const asked = b0.numbers.filter((r) => (r.pay && r.pay.choice === null) || (r.ask && r.ask.chosen === null));
        stats.asked += asked.length;
        stats.aiRows += asked.filter((r) => r.field.reason === AI_ONLY_REASON).length;
        stats.amountAsks += asked.filter((r) => r.ask).length;
        const askedIdx = new Set(asked.map((r) => r.field.payIdx));
        const where = () => `case ${k}: ${JSON.stringify(payments)}`;

        // P1
        F.truth.forEach((a, j) => {
          const row = rows0.find((f) => f.payIdx === j);
          expect(shows(row, a) || !!row?.choices?.some((v) => cents(v) === cents(a)), `P1 transfer ${j} (${a}) ${where()} ${JSON.stringify(row)}`).toBe(true);
        });

        // P2: remove every asked row, either side of each mismatch
        const never = F.truth.filter((_, j) => !askedIdx.has(j) && !rows0.find((f) => f.payIdx === j)?.sides);
        const want2 = never.reduce((s, v) => s + cents(v), 0);
        const removed = asked.reduce((s, r) => choosePayment(s, r, "remove"), emptyReviewState());
        for (const side of ["receipt", "chat"] as const) {
          const t2 = totalCents(pb, applyReview(inputs, settle(b0, removed, () => side)).fields, c.meta);
          expect(t2, `P2 (${side}) total ${t2 / 100} < never-asked ${want2 / 100} ${where()}`).toBeGreaterThanOrEqual(want2);
        }

        // P3: the careful victim
        let s = emptyReviewState();
        for (const r of asked) {
          if (r.ask) {
            const j = r.field.payIdx!;
            const truth = F.truth[j];
            s = truth !== undefined && r.ask.choices.some((v) => cents(v) === cents(truth)) ? chooseAmount(s, r, truth) : choosePayment(s, r, "keep");
          } else s = choosePayment(s, r, r.field.reason === AI_ONLY_REASON ? "remove" : "keep");
        }
        s = settle(b0, s, (f) => (f.payIdx !== undefined && cents(f.sides?.receipt.value) === cents(F.truth[f.payIdx]) ? "receipt" : "chat"));
        const t3 = totalCents(pb, applyReview(inputs, s).fields, c.meta);
        const want3 = F.truth.reduce((a, v) => a + cents(v), 0);
        expect(t3, `P3 total ${t3 / 100} < ${want3 / 100} ${where()}`).toBeGreaterThanOrEqual(want3);
      }
      // the generator reached the asked paths
      expect(stats.asked).toBeGreaterThan(0);
      console.info(`${F.name}: ${PER} cases, ${JSON.stringify(stats)}`);
    }, process.env.FUZZ_FULL ? 1_800_000 : 300_000);
  }
});
