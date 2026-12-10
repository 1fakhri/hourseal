// Task U5: the U4 review's judge-visible follow-ups. Each case runs the device pipeline end to end (testkit).
import { describe, expect, it } from "vitest";
import type { RenderedPlaybook } from "@/lib/playbooks/types";
import { applyReview, emptyReviewState, type ReviewInputs, type ReviewState } from "./model";
import { amountSource, buildBeats } from "./beats";
import { maskedTail, renderPlaybook } from "@/lib/playbooks/render";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import type { ReviewField } from "./buildFields";
import { digitsOf } from "@/lib/privacy/detect";
import { india, indonesia, indonesiaModel, report } from "./testkit";

const PAYEE = "secure.helpdesk.mh@okaxis"; // the India demo receipt's payee
const CHAT_UPI = "rbi.safecustody@oksbi"; // the UPI ID the scammer's chat asked for

/** Every place the report says where the ₹50,000 went: the 1930 line, the portal's "Paid to", the bank letter. */
function paidTo(r: RenderedPlaybook) {
  const fields = r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields));
  return {
    call: r.callCard!.lines.map((l) => l.text).filter((l) => /\bI paid to\b/.test(l)),
    portal: fields.filter((f) => f.label.startsWith("Paid to")).map((f) => f.value),
    letter: r.letters.find((l) => l.id === "bank-letter")!.text.split("\n").filter((l) => /paid to/i.test(l)),
  };
}
const withOverride = (o: ReviewState["overrides"][number]): ReviewState => ({ ...emptyReviewState(), overrides: [o] });

describe("U5 item 1: 'Paid to' follows the user's edits (one pairing for the payee and the fields)", () => {
  it("a misread receipt amount the user corrects, so the receipt now pairs: every surface names the receipt's payee", () => {
    // the OCR dropped a digit of ₹49,999 and read no reference: the receipt pairs with no payment as read
    const inputs = india("rules", { amount: "4999.00", ref: null });
    const asRead = paidTo(report(inputs));
    // as read: the receipt is a ₹4,999 payment of its own, so the chat's ₹50,000 is not the receipt's
    expect(asRead.call).toEqual([`Payment 1. I paid to UPI ID ${CHAT_UPI}.`, `Payment 2. I paid to UPI ID ${PAYEE}.`]);
    const r = paidTo(report(inputs, withOverride({ t: "receipt", fileId: "r1", key: "amount", value: "49999.00" })));
    expect(r.call).toEqual([`I paid to UPI ID ${PAYEE}.`]);
    expect(r.portal.length).toBeGreaterThan(0);
    for (const v of r.portal) expect(v).toBe(PAYEE);
    expect(r.letter.length).toBeGreaterThan(0);
    for (const l of r.letter) {
      expect(l).toContain(`paid to UPI ID ${PAYEE}`);
      expect(l).not.toContain(CHAT_UPI);
    }
  });

  it("an edit that un-pairs the receipt no longer ties the receipt's payee to the chat's payment", () => {
    // as read the receipt pairs by its amount (no reference read; its time is 24 minutes off the victim's message)
    const inputs = india("rules", { ref: null });
    expect(paidTo(report(inputs)).call).toEqual([`I paid to UPI ID ${PAYEE}.`]); // control
    // the user corrects the receipt: it was for ₹20,000, so it is not the ₹50,000 the chat states
    const s = withOverride({ t: "receipt", fileId: "r1", key: "amount", value: "20000.00" });
    const view = applyReview(inputs, s);
    const chatPay = view.fields.find((f) => f.key === "payment.amount" && f.value === "50000")!;
    expect(chatPay.source.kind).not.toBe("receipt");
    const payee = view.fields.find((f) => f.key === "suspect.upi" && f.value === PAYEE)!;
    expect(payee.payIdxs ?? []).not.toContain(chatPay.payIdx);
    const chat = view.fields.find((f) => f.key === "suspect.upi" && f.value === CHAT_UPI)!;
    expect(chat.payIdxs ?? []).toContain(chatPay.payIdx);
    // and the report says so: no line ties ₹50,000 to the receipt's payee
    // and the report says so on every surface: the ₹50,000 went where the chat says, the receipt's ₹20,000 to its payee
    const r = paidTo(report(inputs, s));
    expect(r.call).toEqual([`Payment 1. I paid to UPI ID ${CHAT_UPI}.`, `Payment 2. I paid to UPI ID ${PAYEE}.`]);
    expect(r.letter).toHaveLength(2);
    expect(r.letter[0]).toMatch(new RegExp(`^1\\. ₹50,000 .*paid to UPI ID ${CHAT_UPI}$`));
    expect(r.letter[1]).toMatch(new RegExp(`^2\\. ₹20,000 .*paid to UPI ID ${PAYEE}$`));
  });

  it("two receipts: the one an edit un-pairs is its own payment row, paid to the account it shows", () => {
    const inputs = indonesia("rules");
    const own = "0231847562"; // the second receipt's account (BCA)
    const s: ReviewState = {
      ...emptyReviewState(),
      overrides: [
        { t: "receipt", fileId: "r2", key: "amount", value: "9000000" },
        { t: "receipt", fileId: "r2", key: "time", value: "2026-11-20T23:30:00+07:00" },
      ],
    };
    const view = applyReview(inputs, s);
    const row = view.fields.find((f) => f.key === "payment.amount" && f.value === "9000000")!;
    expect(row.source).toMatchObject({ kind: "receipt", fileId: "r2" });
    const acc = view.fields.find((f) => f.key === "suspect.account" && digitsOf(f.value) === own)!;
    expect(acc.payIdxs).toContain(row.payIdx);
    // the other receipt keeps its own payment and payee
    const first = view.fields.find((f) => f.key === "payment.amount" && f.value === "2500000")!;
    const bri = view.fields.find((f) => f.key === "suspect.account" && digitsOf(f.value) === "771201009834105")!;
    expect(bri.payIdxs).toEqual([first.payIdx]);
  });
});

describe("U5 item 2: short English model text never reaches an Indonesian form", () => {
  const formText = (r: RenderedPlaybook) => [...r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields.filter((x) => x.kind !== "do").map((x) => x.value))), ...r.letters.map((l) => l.text)].join("\n");
  const ID_STORY = "Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara. Kemudian saya mentransfer Rp 2.500.000 ke rekening {ACC}.";

  it("one-line English timeline entries are replaced by the Indonesian (quoted) chronology", () => {
    const inputs = indonesiaModel(ID_STORY, ["Scammer requested OTP.", "Transferred Rp 1.500.000."]);
    const r = report(inputs);
    const text = formText(r);
    expect(text).not.toContain("Scammer requested OTP");
    expect(text).not.toContain("Transferred Rp 1.500.000");
    const chron = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Kronologi"))!.value;
    expect(chron).toMatch(/CS Bank Nusantara \(pihak lain\) menulis: “/);
  });

  it("a short English story is not offered: the user writes the story in their own words", () => {
    const inputs = indonesiaModel("Scammer requested OTP. Transferred Rp 2.500.000.", ["Pelaku meminta kode OTP."]);
    const story = applyReview(inputs, emptyReviewState()).fields.find((f) => f.key === "scam.narrative")!;
    expect(story).toMatchObject({ value: "", ownWords: true });
  });

  it("control: the same lines in Bahasa Indonesia are used as the model wrote them", () => {
    const inputs = indonesiaModel(ID_STORY, ["Pelaku meminta kode OTP.", "Korban mentransfer Rp 1.500.000."]);
    const r = report(inputs);
    const chron = r.forms[0].steps.flatMap((s) => s.fields).find((f) => f.label.startsWith("Kronologi"))!.value;
    expect(chron).toContain("Pelaku meminta kode OTP.");
    expect(chron).toContain("Korban mentransfer Rp 1.500.000.");
    expect(formText(r)).toContain("Saya dihubungi oleh orang yang mengaku sebagai CS Bank Nusantara.");
  });
});

describe("U5 item 3: a masked account number is never offered to copy into a form", () => {
  const fieldsOf = (r: RenderedPlaybook) => r.forms.flatMap((f) => f.steps.flatMap((s) => s.fields));

  it("Indonesia: IASC Data Korban's account is still needed, with the receipt's last digits as the hint", () => {
    const r = report(indonesia("rules"));
    for (const f of r.forms) {
      const korban = f.steps.find((s) => s.title.startsWith("Step 2"))!.fields;
      expect(korban.find((x) => x.label.startsWith("Nama Bank"))).toMatchObject({ value: "BCA", missing: false });
      expect(korban.find((x) => x.label.startsWith("Nomor Rekening"))).toMatchObject({ value: "", missing: true, masked: { last: "7764", role: "victim" } });
    }
  });

  it("India: the portal's debited account is still needed the same way (the receipt shows XXXX4821)", () => {
    const debited = fieldsOf(report(india("rules"))).filter((f) => f.label.startsWith("Debited account"));
    expect(debited.length).toBeGreaterThan(0);
    for (const f of debited) expect(f).toMatchObject({ value: "", missing: true, masked: { last: "4821", role: "victim" } });
  });

  it("no form field anywhere offers a masked number as its value", () => {
    for (const r of [report(india("rules")), report(indonesia("rules"))])
      for (const f of fieldsOf(r)) if (!f.missing && f.kind !== "do") expect(f.value, f.label).not.toMatch(/[X*•]{2,}[\s-]*\d{2,}/i);
  });

  it("control: a full account number the user typed is offered to copy as usual", () => {
    const inputs = indonesia("rules");
    const s: ReviewState = { ...emptyReviewState(), overrides: [{ t: "receipt", fileId: "r1", key: "payerAccount", value: "8830127764" }, { t: "receipt", fileId: "r2", key: "payerAccount", value: "8830127764" }] };
    for (const f of report(inputs, s).forms) {
      const acc = f.steps.find((x) => x.title.startsWith("Step 2"))!.fields.find((x) => x.label.startsWith("Nomor Rekening"))!;
      expect(acc).toMatchObject({ value: "8830127764", missing: false });
      expect(acc.masked).toBeUndefined();
    }
  });
});

describe("U5 item 4: an amount no message names says so plainly; 'Only the AI read this amount' only when an AI ran", () => {
  /** The Indonesia demo with Rp 12.500.000 also offered (as a request naming it would be; since U6 item 7 the demo's
   *  "suspicious transaction" figure is no longer a choice). */
  const offered = (provider: "rules" | "gemini"): ReviewInputs => {
    const inputs = indonesia(provider);
    const add = <T extends { amountChoices?: string[] }>(ps: T[] | undefined) => ps?.map((p) => (p.amountChoices ? { ...p, amountChoices: [...p.amountChoices, "12500000"] } : p));
    const x = { ...inputs.x, payments: add(inputs.x.payments)!, ...(inputs.x.rulePayments ? { rulePayments: add(inputs.x.rulePayments) } : {}) };
    return { ...inputs, x };
  };
  /** ...with no message naming Rp 12.500.000 any more (the rows as extracted). */
  const unnamed = (provider: "rules" | "gemini"): ReviewInputs => {
    const inputs = offered(provider);
    const messages = inputs.opts.messages!.map((m) => (m.text.includes("12.500.000") ? { ...m, text: m.text.replace("Rp 12.500.000", "sejumlah besar") } : m));
    return { ...inputs, opts: { ...inputs.opts, messages } };
  };
  const sourcesOf = (inputs: ReviewInputs) => {
    const row = buildBeats(inputs, emptyReviewState()).numbers.find((r) => r.ask)!;
    const ctx = { byId: new Map((inputs.opts.messages ?? []).map((m) => [m.id, m])), victim: "Dewi Lestari", tz: inputs.opts.tz, country: inputs.opts.country };
    return Object.fromEntries(row.ask!.choices.map((v, i) => [v, amountSource(row.ask!.from[i], v, ctx)]));
  };

  it("rules provider: no AI ran, so the amount reads 'We couldn't find this amount in a message'", () => {
    expect(sourcesOf(unnamed("rules"))).toEqual({ "2500000": "On your receipt", "12500000": "We couldn't find this amount in a message" });
  });

  it("a model provider: the amount only the AI reported still says so", () => {
    expect(sourcesOf(unnamed("gemini"))).toEqual({ "2500000": "On your receipt", "12500000": "Only the AI read this amount" });
  });

  it("control: a message that names the amount is quoted under either provider", () => {
    for (const p of ["rules", "gemini"] as const) expect(sourcesOf(offered(p))["12500000"]).toMatch(/^In CS Bank Nusantara's message, 9:16 PM: “/);
  });
});

describe("U5 fix round 1, Important 1: no second pairing rule; an un-paired receipt's own row is always tied", () => {
  const to20k = withOverride({ t: "receipt", fileId: "r1", key: "amount", value: "20000.00" });

  it("the chat states no destination for ₹50,000: an edit that un-pairs the receipt leaves its payee off the ₹50,000", () => {
    const base = india("rules", { ref: null });
    // the scammer sent a QR code or said it on a call: the victim's payment names no UPI ID
    const inputs: ReviewInputs = { ...base, x: { ...base.x, payments: base.x.payments.map(({ toToken: _t, ...p }) => (void _t, p)) } };
    // control: as read, the receipt pairs (by amount) and its payee is where the ₹50,000 went
    expect(paidTo(report(inputs)).call).toEqual([`I paid to UPI ID ${PAYEE}.`]);
    const view = applyReview(inputs, to20k);
    const chatPay = view.fields.find((f) => f.key === "payment.amount" && f.value === "50000")!;
    const own = view.fields.find((f) => f.key === "payment.amount" && f.value === "20000.00")!;
    const payee = view.fields.find((f) => f.key === "suspect.upi" && f.value === PAYEE)!;
    expect(payee.payIdxs).toEqual([own.payIdx]);
    const r = paidTo(report(inputs, to20k));
    expect(r.call).toContain(`Payment 2. I paid to UPI ID ${PAYEE}.`);
    for (const l of [...r.call, ...r.letter].filter((x) => /^(Payment 1\.|1\. ₹50,000)/.test(x))) expect(l).not.toContain(PAYEE);
    expect(chatPay.payIdx).not.toBe(own.payIdx);
  });

  it("a receipt payee the extraction did not list: the un-paired receipt's own row is still tied to it, never a guess", () => {
    const base = india("gemini", { ref: null });
    const tok = [...base.map].find(([, e]) => e.value === PAYEE)![0];
    const inputs: ReviewInputs = { ...base, x: { ...base.x, suspects: base.x.suspects.filter((s) => s.token !== tok) } };
    const view = applyReview(inputs, to20k);
    const own = view.fields.find((f) => f.key === "payment.amount" && f.value === "20000.00")!;
    expect(view.fields.find((f) => f.key === "suspect.upi" && f.value === PAYEE)?.payIdxs).toEqual([own.payIdx]);
    const r = paidTo(report(inputs, to20k));
    expect(r.call).toEqual([`Payment 1. I paid to UPI ID ${CHAT_UPI}.`, `Payment 2. I paid to UPI ID ${PAYEE}.`]);
    expect(r.letter[1]).toMatch(new RegExp(`^2\\. ₹20,000 .*paid to UPI ID ${PAYEE}$`));
  });
});

describe("U5 fix round 1, Important 2: a masked own account is worded honestly in the 1930 script and both letters", () => {
  const texts = (r: RenderedPlaybook) => [
    ...(r.callCard?.lines.map((l) => l.text) ?? []),
    ...r.letters.map((l) => l.text),
    ...r.forms.flatMap((f) => f.steps.flatMap((x) => x.fields.filter((y) => y.kind !== "do").map((y) => y.value))),
  ];

  it("India: the 1930 card says which digits the account ends in, and the bank letter says 'my account ending 4821'", () => {
    const r = report(india("rules"));
    const call = r.callCard!.lines.map((l) => l.text);
    expect(call).toContain("My bank account number ends in 4821.");
    const letter = r.letters.find((l) => l.id === "bank-letter")!.text;
    expect(letter).toContain("I am writing to report a cyber fraud on my account ending 4821.");
    for (const t of texts(r)) expect(t).not.toContain("XXXX4821");
  });

  it("Indonesia: the police letter leaves the number to fill in, with the last digits, and lists it under what it needs", () => {
    const r = report(indonesia("rules"));
    const letter = r.letters.find((l) => l.id === "kronologi")!;
    expect(letter.text.split("\n")).toContain("Nomor rekening saya: ____________ (berakhiran 7764)");
    expect(letter.needs).toContain("your full account number");
    for (const t of texts(r)) expect(t).not.toContain("XXXXXX7764");
  });

  it("control: a full account number the user typed is written as it is", () => {
    const own = (fileId: string): ReviewState["overrides"][number] => ({ t: "receipt", fileId, key: "payerAccount", value: "8830124821" });
    const ri = report(india("rules"), { ...emptyReviewState(), overrides: [own("r1")] });
    expect(ri.callCard!.lines.map((l) => l.text)).toContain("My bank account is 8830124821.");
    expect(ri.letters.find((l) => l.id === "bank-letter")!.text).toContain("a cyber fraud on my account 8830124821.");
    const rd = report(indonesia("rules"), { ...emptyReviewState(), overrides: [own("r1"), own("r2")] });
    const k = rd.letters.find((l) => l.id === "kronologi")!;
    expect(k.text.split("\n")).toContain("Nomor rekening saya: 8830124821");
    expect(k.needs).not.toContain("your full account number");
  });
});

describe("U5 fix round 1, Minors 1 and 2: maskedTail", () => {
  it("reads the last digits of fully and partly masked numbers", () => {
    for (const [v, last] of [
      ["XXXXXX7764", "7764"],
      ["XXXX4821", "4821"],
      ["**** 4821", "4821"],
      ["XXXX-XXXX-4821", "4821"],
      ["50100XXXX6375", "6375"],
      ["5010 XXXX XXXX 6375", "6375"],
    ] as const)
      expect(maskedTail(v), v).toBe(last);
  });

  it("a full number or a long tail is not masked", () => {
    for (const v of ["50100482916375", "8830124821", "XX1234567", "secure.helpdesk.mh@okaxis", "Rohan Verma", ""]) expect(maskedTail(v), v).toBeNull();
  });

  it("runs in linear time on long runs of mask characters (no catastrophic backtracking)", () => {
    const t0 = performance.now();
    for (const v of ["X".repeat(26) + "!", "X".repeat(26) + "1234567", "X".repeat(5000) + "!", "X ".repeat(3000) + "-!"]) maskedTail(v);
    expect(performance.now() - t0).toBeLessThan(100);
  });
});

describe("U5 fix round 2, Important: a payment nothing ties keeps the 'check which' hedge, even next to a tied one", () => {
  const PAY_NOTE = "Check which payee this payment went to.";
  const LETTER_NEED = "Check which account each payment went to";
  const to20k = withOverride({ t: "receipt", fileId: "r1", key: "amount", value: "20000.00" });
  /** India, the chat naming no destination for ₹50,000, the receipt edited to ₹20,000: payment 2 tied, payment 1 not */
  const mixed = (keep?: (tok: string) => boolean): ReviewInputs => {
    const base = india("rules", { ref: null });
    const suspects = keep ? base.x.suspects.filter((x) => keep(x.token)) : base.x.suspects;
    return { ...base, x: { ...base.x, suspects, payments: base.x.payments.map(({ toToken: _t, ...p }) => (void _t, p)) } };
  };
  const lines = (r: RenderedPlaybook) => r.callCard!.lines;
  const portalPaidTo = (r: RenderedPlaybook) => r.forms[0].steps.flatMap((x) => x.fields).filter((f) => f.label.startsWith("Paid to"));
  const bankLetter = (r: RenderedPlaybook) => r.letters.find((l) => l.id === "bank-letter")!;

  it("mixed: the untied ₹50,000's payee lines are hedged on the card, the portal and the letter; the tied ₹20,000's are not", () => {
    const r = report(mixed(), to20k);
    const p1 = lines(r).find((l) => l.text.startsWith("Payment 1. I paid to"))!;
    const p2 = lines(r).find((l) => l.text.startsWith("Payment 2. I paid to"))!;
    expect(p1.text).not.toContain(PAYEE);
    expect(p1.note).toContain(PAY_NOTE);
    expect(p2).toMatchObject({ text: `Payment 2. I paid to UPI ID ${PAYEE}.` });
    expect(p2.note ?? "").not.toContain(PAY_NOTE);
    const [f1, f2] = portalPaidTo(r);
    expect(f1.note).toContain(PAY_NOTE);
    expect(f2).toMatchObject({ value: PAYEE });
    expect(f2.note ?? "").not.toContain(PAY_NOTE);
    expect(bankLetter(r).needs).toContain(LETTER_NEED);
  });

  it("mixed, with a single candidate left for the untied payment: named, and still hedged", () => {
    const keepTok = (v: string) => [...india().map].find(([, e]) => e.value === v)?.[0];
    const keep = new Set([keepTok(CHAT_UPI), keepTok(PAYEE)]);
    const inputs = mixed((tok) => keep.has(tok) || !/^\[(UPI|ACC)-/.test(tok));
    const r = report(inputs, to20k);
    const p1 = lines(r).find((l) => l.text.startsWith("Payment 1. I paid to"))!;
    expect(p1.text).toBe(`Payment 1. I paid to UPI ID ${CHAT_UPI}.`);
    expect(p1.note).toContain(PAY_NOTE);
    expect(portalPaidTo(r)[0].note).toContain(PAY_NOTE);
    expect(bankLetter(r).needs).toContain(LETTER_NEED);
  });

  it("all tied (the demos): no hedge anywhere, as before", () => {
    const ri = report(india("rules"));
    expect(lines(ri).every((l) => !(l.note ?? "").includes(PAY_NOTE))).toBe(true);
    expect(bankLetter(ri).needs).not.toContain(LETTER_NEED);
    const rd = report(indonesia("rules"));
    expect(rd.forms.flatMap((f) => f.notes ?? []).join(" ")).not.toMatch(/matched payments to accounts by order/);
  });

  it("none tied, several suspects: one payment lists every suspect, now hedged (U5 fix round 3 ruling)", () => {
    const base = india("rules");
    const noDest = { ...base, receipts: [], x: { ...base.x, payments: base.x.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i))).map(({ toToken: _t, ...p }) => (void _t, p)) } };
    const r = report(noDest);
    const one = lines(r).find((l) => l.text.startsWith("I paid to"))!;
    expect(one.text).toBe(`I paid to UPI ID ${CHAT_UPI} / UPI ID ${PAYEE} / UPI ID mcc.verifydesk@ybl / account 50100482916375.`);
    expect(one.note).toContain(PAY_NOTE);
    expect(bankLetter(r).needs).toContain(LETTER_NEED);
  });

  it("per-account forms: an account nothing ties keeps the 'matched by order' note next to a tied one", () => {
    let n = 0;
    const f = (key: ReviewField["key"], value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
      id: `${key}:${++n}`, key, label: key, value, source: { kind: "user" }, status: "ok", confirmed: true, ...extra,
    });
    const fields = [
      f("payment.amount", "2500000", { payIdx: 0 }),
      f("payment.time", "2026-11-20T21:42:00+07:00", { payIdx: 0 }),
      f("payment.amount", "1500000", { payIdx: 1 }),
      f("payment.time", "2026-11-20T21:56:00+07:00", { payIdx: 1 }),
      f("suspect.account", "771201009834105", { payIdxs: [0] }),
      f("suspect.account", "0231847562"),
    ];
    const meta = { country: "id" as const, role: "victim" as const, tz: "Asia/Jakarta", openedAt: "2026-11-20T17:00:00.000Z" };
    const forms = renderPlaybook(indonesiaPlaybook, fields, meta).forms;
    const note = "We matched payments to accounts by order. Check which payment went to this account.";
    expect(forms[0].notes ?? []).not.toContain(note); // tied
    expect(forms[1].notes ?? []).toContain(note); // untied, one payment left: still a guess
  });

  it("per-account forms: a lone account nothing ties, next to a payment tied to another suspect, is hedged (round 3)", () => {
    let n = 0;
    const f = (key: ReviewField["key"], value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
      id: `${key}:${++n}`, key, label: key, value, source: { kind: "user" }, status: "ok", confirmed: true, ...extra,
    });
    const fields = [
      f("payment.amount", "2500000", { payIdx: 0 }),
      f("payment.time", "2026-11-20T21:42:00+07:00", { payIdx: 0 }),
      f("payment.amount", "1500000", { payIdx: 1 }),
      f("payment.time", "2026-11-20T21:56:00+07:00", { payIdx: 1 }),
      f("suspect.upi", "verif.aman@okbca", { payIdxs: [0] }),
      f("suspect.account", "0231847562"),
    ];
    const meta = { country: "id" as const, role: "victim" as const, tz: "Asia/Jakarta", openedAt: "2026-11-20T17:00:00.000Z" };
    const forms = renderPlaybook(indonesiaPlaybook, fields, meta).forms;
    expect(forms).toHaveLength(1);
    expect(forms[0].notes ?? []).toContain("Nothing ties a payment to this account. Check which payment went to it.");
  });
});

describe("U5 fix round 2, Minor: a single leading mask character is masked; plain digits never are", () => {
  it("X1234, •4821, XXXX4821, 50100XXXX6375 are masked; 50100482916375 is not", () => {
    expect(maskedTail("X1234")).toBe("1234");
    expect(maskedTail("•4821")).toBe("4821");
    expect(maskedTail("XXXX4821")).toBe("4821");
    expect(maskedTail("50100XXXX6375")).toBe("6375");
    expect(maskedTail("50100482916375")).toBeNull();
    expect(maskedTail("5010X6375")).toBeNull(); // one mask character between digits is not enough
  });

  it("the 1930 card and the forms treat X1234 as masked", () => {
    const own = withOverride({ t: "receipt", fileId: "r1", key: "payerAccount", value: "X1234" });
    const r = report(india("rules"), own);
    expect(r.callCard!.lines.map((l) => l.text)).toContain("My bank account number ends in 1234.");
    const debited = r.forms.flatMap((f) => f.steps.flatMap((x) => x.fields)).filter((x) => x.label.startsWith("Debited account"));
    for (const d of debited) expect(d).toMatchObject({ value: "", missing: true, masked: { last: "1234" } });
  });
});

describe("U5 fix round 3: a payee tied to one payment is never another's; any payee shown for an untied payment is hedged", () => {
  const PAY_NOTE = "Check which payee this payment went to.";
  const LETTER_NEED = "Check which account each payment went to";
  const to20k = withOverride({ t: "receipt", fileId: "r1", key: "amount", value: "20000.00" });
  const tokOf = (v: string) => [...india().map].find(([, e]) => e.value === v)?.[0];
  /** India with only these UPI/account suspects (other kinds kept), and no destination stated for the chat's payment */
  const only = (vals: string[], misread: Parameters<typeof india>[1] = { ref: null }, receipts = true): ReviewInputs => {
    const base = india("rules", misread);
    const keep = new Set(vals.map(tokOf));
    return {
      ...base,
      receipts: receipts ? base.receipts : [],
      x: {
        ...base.x,
        suspects: base.x.suspects.filter((x) => keep.has(x.token) || !/^\[(UPI|ACC)-/.test(x.token)),
        payments: base.x.payments.filter((p) => receipts || p.sourceIds.some((i) => /^m\d+$/.test(i))).map(({ toToken: _t, ...p }) => (void _t, p)),
      },
    };
  };
  const bankLetter = (r: RenderedPlaybook) => r.letters.find((l) => l.id === "bank-letter")!;

  it("the only suspect is tied to payment 2: payment 1 says its payee is unknown, never that one, on the card and the letter", () => {
    const r = report(only([PAYEE]), to20k);
    const card = r.callCard!.lines;
    const p1 = card.find((l) => l.text.startsWith("Payment 1. I paid to"))!;
    expect(p1.text).not.toContain(PAYEE);
    expect(p1).toMatchObject({ text: "Payment 1. I paid to ____________.", missing: true });
    expect(card.find((l) => l.text.startsWith("Payment 2. I paid to"))!.text).toBe(`Payment 2. I paid to UPI ID ${PAYEE}.`);
    const rows = bankLetter(r).text.split("\n").filter((l) => /^\d\. /.test(l));
    expect(rows[0]).toMatch(/^1\. ₹50,000 .*paid to ____________$/);
    expect(rows[0]).not.toContain(PAYEE);
    expect(bankLetter(r).needs).toContain("who you paid");
    const paidTo = r.forms[0].steps.flatMap((x) => x.fields).filter((f) => f.label.startsWith("Paid to"));
    expect(paidTo[0]).toMatchObject({ value: "", missing: true });
    expect(paidTo[1]).toMatchObject({ value: PAYEE, missing: false });
  });

  it("control: one suspect, one untied payment, nothing tied: named without a hedge, as today", () => {
    const r = report(only([CHAT_UPI], {}, false));
    const line = r.callCard!.lines.find((l) => l.text.startsWith("I paid to"))!;
    expect(line.text).toBe(`I paid to UPI ID ${CHAT_UPI}.`);
    expect(line.note ?? "").not.toContain(PAY_NOTE);
    expect(bankLetter(r).needs).not.toContain(LETTER_NEED);
  });

  it("a receipt that shows a payee but no amount, time or reference: the single payment's listed payees are hedged", () => {
    const base = india("rules", { amount: null, time: null, ref: null });
    const inputs: ReviewInputs = { ...base, x: { ...base.x, payments: base.x.payments.map(({ toToken: _t, ...p }) => (void _t, p)) } };
    const r = report(inputs);
    const line = r.callCard!.lines.find((l) => /I paid to/.test(l.text))!;
    expect(line.text).toContain(PAYEE);
    expect(line.note).toContain(PAY_NOTE);
    expect(bankLetter(r).needs).toContain(LETTER_NEED);
    for (const f of r.forms[0].steps.flatMap((x) => x.fields).filter((x) => x.label.startsWith("Paid to"))) expect(f.note).toContain(PAY_NOTE);
  });
});
