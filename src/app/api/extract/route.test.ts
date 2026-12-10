import { describe, expect, it, vi } from "vitest";
import { RateLimiterMemory } from "rate-limiter-flexible";
import { createExtractHandler, type ExtractDeps } from "@/server/extractHandler";
import { readBodyCapped, BodyTooLargeError, MAX_BODY_BYTES } from "@/server/readBody";
import { createGuard } from "@/server/limits";
import type { Provider } from "@/lib/ai/extract";
import { ExtractionResult } from "@/lib/ai/schema";
import { tokenizedFixture, tokenFor } from "@/lib/ai/__fixtures__/fixtureChat";
import { buildAiRequest } from "@/lib/ai/request";
import { parseChatLines } from "@/lib/ai/prompt";
import type { ChatMessage } from "@/lib/chat/parse";
import { assertNoRawIdentifiers } from "@/lib/privacy/tokenize";

const CASE = "6f1c1d2e-8b0a-4c39-9a51-0d7c3b9e2a11";
const OTHER = "0b9e6a3c-1d2f-4e5a-8b7c-9d0e1f2a3b4c";
const { chat, map } = tokenizedFixture("android-in.txt");
const UPI = tokenFor(map, "rbi.safecustody@oksbi");

const good = JSON.stringify({
  scamType: "digital_arrest",
  tactic: "Posed as police.",
  timeline: [{ at: "2026-11-20T21:41+05:30", actor: "scammer", summary: "Claimed a parcel was seized.", sourceIds: ["m3"] }],
  payments: [{ amount: "50000", currency: "INR", toToken: UPI, sourceIds: ["m13"] }],
  suspects: [{ token: UPI, sourceIds: ["m9"] }],
  narrative: `I paid ${UPI}.`,
});

function setup(over: Partial<ExtractDeps> = {}, reply: () => Promise<string> = async () => good) {
  const generate = vi.fn(async (p: { system: string; user: string }) => (void p, reply()));
  const providers: Provider[] = [{ name: "gemini", model: "m-a", generate }];
  const guarded = createGuard((o) => new RateLimiterMemory(o));
  const deps: ExtractDeps = {
    getCaseOwnerForSession: async () => ({
      userId: "user-1",
      ownedCase: async (id: string) => (id === CASE ? { country: "in" as const } : null),
    }),
    guarded,
    providers: () => providers,
    log: () => {},
    ...over,
  };
  return { POST: createExtractHandler(deps), generate, guarded };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/extract", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

// the victim the user chose (S2b item 3: a chat is read only with one)
const valid = { caseId: CASE, country: "in", chat, receipt: { amount: "49999.00", payee: UPI }, victimSender: tokenFor(map, "Meera Iyer") };

function streamOf(totalBytes: number, chunk = 16 * 1024) {
  let sent = 0;
  let pulls = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      pulls++;
      if (sent >= totalBytes) return c.close();
      const n = Math.min(chunk, totalBytes - sent);
      sent += n;
      c.enqueue(new Uint8Array(n).fill(0x61));
    },
    cancel() {
      cancelled = true;
    },
  }, { highWaterMark: 0 }); // pull only when read
  return { stream, stats: () => ({ sent, pulls, cancelled }) };
}

describe("readBodyCapped", () => {
  it("rejects a body over 200 KB while reading", async () => {
    expect(MAX_BODY_BYTES).toBe(200 * 1024);
    const { stream, stats } = streamOf(5 * 1024 * 1024);
    const req = new Request("http://localhost/x", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    await expect(readBodyCapped(req, MAX_BODY_BYTES)).rejects.toBeInstanceOf(BodyTooLargeError);
    // stopped near the cap, long before the 5 MB were produced
    expect(stats().sent).toBeLessThan(MAX_BODY_BYTES + 64 * 1024);
    expect(stats().cancelled).toBe(true);
  });

  it("rejects on Content-Length before reading anything", async () => {
    const { stream, stats } = streamOf(1024);
    const req = new Request("http://localhost/x", {
      method: "POST",
      body: stream,
      duplex: "half",
      headers: { "content-length": String(MAX_BODY_BYTES + 1) },
    } as RequestInit);
    await expect(readBodyCapped(req, MAX_BODY_BYTES)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(stats().sent).toBe(0);
  });

  it("reads a body under the cap", async () => {
    const req = new Request("http://localhost/x", { method: "POST", body: "{\"a\":1}" });
    expect(await readBodyCapped(req, MAX_BODY_BYTES)).toBe("{\"a\":1}");
  });
});

describe("POST /api/extract", () => {
  it("returns the extraction for the case owner", async () => {
    const { POST } = setup();
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(ExtractionResult.safeParse(body).success).toBe(true);
    expect(body.provider).toBe("gemini");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("401 without a session", async () => {
    const { POST, generate } = setup({ getCaseOwnerForSession: async () => null });
    expect((await POST(post(valid))).status).toBe(401);
    expect(generate).not.toHaveBeenCalled();
  });

  it("refuses a caseId the caller doesn't own", async () => {
    const { POST, generate } = setup();
    const res = await POST(post({ ...valid, caseId: OTHER }));
    expect(res.status).toBe(403);
    expect(generate).not.toHaveBeenCalled();
  });

  it("refuses a country that differs from the case", async () => {
    const { POST, generate } = setup();
    expect((await POST(post({ ...valid, country: "id" }))).status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });

  it("rejects text with a raw account number", async () => {
    const { POST, generate } = setup();
    const raw = `${chat}\nm40 | 2026-11-21 09:20 +05:30 | [NAME-2]: send to 5010 0482 9163 75`;
    const res = await POST(post({ ...valid, chat: raw }));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("5010");
    // and in a receipt field
    expect((await POST(post({ ...valid, receipt: { payee: "rbi.safecustody@oksbi" } }))).status).toBe(400);
    expect((await POST(post({ ...valid, receipt: { ref: "418297365012" } }))).status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });

  it("rejects chat senders that are not tokens, and text outside a message", async () => {
    const { POST, generate } = setup();
    const rawSender = `${chat}\nm40 | 2026-11-21 09:20 +05:30 | Mumbai Cyber Cell: hello`;
    expect((await POST(post({ ...valid, chat: rawSender }))).status).toBe(400);
    // text before the first message header is not attributable to any message id
    expect((await POST(post({ ...valid, chat: `preamble\n${chat}` }))).status).toBe(400);
    // a victimSender must be a token too
    expect((await POST(post({ ...valid, victimSender: "Meera Iyer" }))).status).toBe(400);
    // S2b item 3: a chat without the victim the user chose is refused before any model call (the rules never guess)
    const { victimSender: _v, ...noVictim } = valid;
    void _v;
    expect((await POST(post(noVictim))).status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
    // leading blank lines before the first header are fine
    expect((await POST(post({ ...valid, chat: `\n\n  ${chat}` }))).status).toBe(200);
  });

  it("400 (refunded, no model call) when nothing is left after dropping non-token fields", async () => {
    const { POST, generate } = setup();
    for (let i = 0; i < 25; i++) {
      const res = await POST(post({ ...valid, chat: "", receipt: { ref: "TXN8F3K2", payeeName: "PT Verifikasi Aman" } }));
      expect(res.status).toBe(400);
    }
    expect(generate).not.toHaveBeenCalled();
    // refunded: the session budget is intact
    expect((await POST(post(valid))).status).toBe(200);
  });

  it("drops receipt identifier fields that are not tokens, never sending them, and lists them", async () => {
    const { POST, generate } = setup();
    const receipt = { ...valid.receipt, ref: "TXN8F3K2", payeeName: "PT Verifikasi Aman", payer: "", bank: "HDFC Bank" };
    const res = await POST(post({ ...valid, receipt }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.droppedFields).toEqual(["ref", "payeeName"]);
    expect(ExtractionResult.safeParse(body).success).toBe(true);
    const sent = generate.mock.calls[0][0].user;
    expect(sent).not.toContain("TXN8F3K2");
    expect(sent).not.toContain("Verifikasi");
    expect(sent).toContain("HDFC Bank"); // free-text fields are kept
    // nothing dropped -> an empty list
    expect((await (await POST(post(valid))).json()).droppedFields).toEqual([]);
  });

  it("strips lone surrogates before the provider call", async () => {
    const { POST, generate } = setup();
    const res = await POST(post({ ...valid, chat: `${chat}\nm40 | 2026-11-21 09:20 +05:30 | [NAME-2]: bad \uD800 tail` }));
    expect(res.status).toBe(200);
    const sent = generate.mock.calls[0][0];
    expect(sent.user.isWellFormed()).toBe(true);
    expect(sent.system.isWellFormed()).toBe(true);
    expect(JSON.parse(sent.user.slice(sent.user.indexOf("{"))).chat).toContain("bad � tail");
  });

  it("413 for a body over the cap and 400 for invalid input, never echoing it", async () => {
    const { POST, generate } = setup();
    const big = await POST(post({ ...valid, chat: "x".repeat(MAX_BODY_BYTES) }));
    expect(big.status).toBe(413);
    const long = await POST(post({ ...valid, chat: "a".repeat(12_001) }));
    expect(long.status).toBe(400);
    for (const bad of ["not json", JSON.stringify({ ...valid, extra: 1 }), JSON.stringify({ ...valid, caseId: "nope" }),
      JSON.stringify({ ...valid, receipt: { unknown: "x" } })]) {
      const res = await POST(post(bad));
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).not.toContain("nope");
      expect(text).not.toContain("unknown");
    }
    const wrongType = await POST(post(valid, { "content-type": "text/plain" }));
    expect(wrongType.status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });

  it("429 with the generic message once the session limit is used up", async () => {
    const { POST } = setup();
    for (let i = 0; i < 20; i++) expect((await POST(post(valid))).status).toBe(200);
    const res = await POST(post(valid));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "Too many tries, wait a moment" });
  });

  it("refunds refusals before the model call but never after it ran", async () => {
    const { POST } = setup({}, async () => "prose"); // model runs and fails: rules answer, the point counts
    for (let i = 0; i < 30; i++) expect((await POST(post({ ...valid, caseId: OTHER }))).status).toBe(403);
    for (let i = 0; i < 20; i++) expect((await POST(post(valid))).status).toBe(200);
    expect((await POST(post(valid))).status).toBe(429);
  });

  it("U3: senders no single detection covers whole are one token each, end to end (buildAiRequest, then the sender check)", async () => {
    // a saved contact with its number, a number with a note, an emoji: real chats have all three (U2 re-review 4, OOS 1)
    const odd = ["Rahul 98765 43210", "+91 99887 76655 (Bank)", "\u{1F3E6}"];
    const at = (i: number) => `2026-11-20T21:${String(10 + i)}:00+05:30`;
    const msg = (i: number, sender: string, text: string): ChatMessage => ({ id: `m${i}`, line: i, at: at(i), sender, text, attachments: [], system: false });
    for (const victim of ["Meera Iyer", ...odd]) {
      const messages = [
        msg(1, odd[0], "This is the bank. Pay Rs 5000 to 9876543210@ybl now"),
        msg(2, odd[1], "Your account 50100482916375 will be blocked"),
        msg(3, odd[2], "Call 98765 43210 today"),
        msg(4, "Meera Iyer", "I paid Rs 5000"),
      ];
      const senders = [...odd, "Meera Iyer"];
      const { body } = buildAiRequest({ caseId: CASE, country: "in", messages, senders, receipts: [null], victim, map: new Map() });
      // each sender field is exactly one token, and only the picked string is the victim's
      const lines = parseChatLines(body.chat);
      expect(lines.length, victim).toBe(4);
      for (const l of lines) expect(l.sender, `${victim} / ${l.id}`).toMatch(/^\[[A-Z]+-\d+\]$/);
      expect(lines.filter((l) => l.sender === body.victimSender).map((l) => messages.find((m) => m.id === l.id)!.sender), victim).toEqual([victim]);
      // no raw run of 9 or more digits in what any message says or who sent it (separators ignored), and the guard holds
      for (const l of lines) expect(`${l.sender}: ${l.text}`.replace(/[\s\-.+()]/g, ""), victim).not.toMatch(/\d{9,}/);
      assertNoRawIdentifiers(body.chat);
      const { POST, generate } = setup();
      const res = await POST(post(body));
      expect(res.status, victim).toBe(200);
      // the sender check passed: the model was called
      expect(generate, victim).toHaveBeenCalledTimes(1);
    }
  });

  it("answers with rules, labelled, when every provider fails", async () => {
    const { POST } = setup({}, async () => Promise.reject(Object.assign(new Error("x"), { status: 503 })));
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    expect((await res.json()).provider).toBe("rules");
  });
});

describe("L8: per-IP charge before the session lookup", () => {
  it("an IP over the pre-auth budget is refused (429) without any session lookup", async () => {
    const lookup = vi.fn(async () => null);
    const { POST } = setup({ getCaseOwnerForSession: lookup });
    for (let i = 0; i < 300; i++) await POST(post(valid));
    lookup.mockClear();
    const res = await POST(post(valid));
    expect(res.status).toBe(429);
    expect(lookup).not.toHaveBeenCalled();
  });
});
