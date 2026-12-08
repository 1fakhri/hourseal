import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RateLimiterMemory } from "rate-limiter-flexible";
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { createGuard, LIMITS } from "@/server/limits";
import { createSealHandler, SEAL_MAX_BODY_BYTES, type NewPack, type PacksStore, type SealDeps } from "@/server/sealHandler";
import { createPacer, createTimestamper, tsaTargets, type Timestamper } from "@/server/timestamp";
import { canonicalJson, manifestSha256, type Manifest } from "@/lib/pack/manifest";
import { bytesToBase64, hexToBytes } from "@/lib/tsa/bytes";
import { verifyTimestamp } from "@/lib/tsa/verify";
import { makeToken, makeTstInfo, testPki, toPem } from "@/lib/tsa/testing/forge";

const fx = resolve(import.meta.dirname, "../../../lib/tsa/__fixtures__");
const FREETSA = new Uint8Array(readFileSync(resolve(fx, "freetsa.tsr")));
const DIGICERT = new Uint8Array(readFileSync(resolve(fx, "digicert.tsr")));
// The recorded tokens were issued for this exact canonical manifest (sealed-input.json).
const MANIFEST: Manifest = JSON.parse(readFileSync(resolve(fx, "sealed-input.json"), "utf8"));
const HASH = readFileSync(resolve(fx, "sealed-input.sha256"), "utf8").trim();
const NONCE = hexToBytes("20479e91e363bf04");
const CASE = MANIFEST.caseId;
const OTHER = "0b9e6a3c-1d2f-4e5a-8b7c-9d0e1f2a3b4c";
const PRIMARY = "https://freetsa.example/tsr";
const FALLBACK = "http://digicert.example";
// The recorded tokens were issued at 11:25:45-46 UTC; the server clock is set just after.
const RECORDED_NOW = () => Date.parse("2026-11-29T11:26:00Z");

type Row = NewPack & { id: string };

function memoryPacks(rows: Row[] = []): PacksStore & { rows: Row[] } {
  let n = 0;
  return {
    rows,
    async latest(caseId) {
      const mine = rows.filter((r) => r.case_id === caseId).sort((a, b) => b.version - a.version);
      return mine[0] ? { id: mine[0].id, version: mine[0].version } : null;
    },
    async insert(row) {
      if (rows.some((r) => r.case_id === row.case_id && r.version === row.version)) return { conflict: true as const };
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      rows.push({ ...row, id });
      return { id };
    },
  };
}

const reply = (body: Uint8Array) =>
  new Response(body.slice(), { status: 200, headers: { "content-type": "application/timestamp-reply" } });

/** A fetch that answers per TSA URL: a recorded token, a hang (until aborted), or an error. */
function tsaFetch(plan: Record<string, "freetsa" | "digicert" | "hang" | "500">) {
  const calls: string[] = [];
  const fn = vi.fn((url: string, init: RequestInit) => {
    calls.push(url);
    const what = plan[url];
    if (what === "hang") return new Promise<Response>((_, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason)));
    if (what === "500") return Promise.resolve(new Response("no", { status: 500 }));
    return Promise.resolve(reply(what === "digicert" ? DIGICERT : FREETSA));
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

function realTimestamper(plan: Parameters<typeof tsaFetch>[0], pace?: () => Promise<boolean>) {
  const f = tsaFetch(plan);
  const ts = createTimestamper({
    tsas: [{ url: PRIMARY, pace }, { url: FALLBACK }],
    fetch: f.fetch,
    timeoutMs: 50,
    nonce: () => NONCE.slice(),
    now: RECORDED_NOW,
  });
  return { ts, calls: f.calls };
}

// For flows whose manifest has no recorded token: a stand-in that returns the FreeTSA token.
const stubTimestamper = (): Timestamper & { mock: ReturnType<typeof vi.fn> } => {
  const mock = vi.fn(async (sha256Hex: string) => ({ sha256Hex, tsr: FREETSA, tsa: "www.freetsa.org", tsaTime: new Date("2026-11-29T11:25:45Z"), url: PRIMARY }));
  return Object.assign((h: string) => mock(h), { mock });
};

function setup(over: Partial<SealDeps> = {}, opts: { packs?: ReturnType<typeof memoryPacks>; timestamp?: Timestamper } = {}) {
  const packs = opts.packs ?? memoryPacks();
  const logs: Record<string, unknown>[] = [];
  const timestamp = opts.timestamp ?? realTimestamper({ [PRIMARY]: "freetsa", [FALLBACK]: "digicert" }).ts;
  const deps: SealDeps = {
    getCaseOwnerForSession: async () => ({
      userId: "user-1",
      ownedCase: async (id: string) => (id === CASE ? { country: "in" as const } : null),
    }),
    guarded: createGuard((o) => new RateLimiterMemory(o)),
    packs: () => packs,
    timestamp: () => timestamp,
    log: (l) => logs.push(l),
    ...over,
  };
  return { POST: createSealHandler(deps), packs, logs };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/seal", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const valid = { caseId: CASE, manifest: MANIFEST, sha256: HASH };

describe("POST /api/seal", () => {
  it("the fixture manifest is canonical and hashes to the recorded hash", async () => {
    expect(canonicalJson(MANIFEST)).toBe(readFileSync(resolve(fx, "sealed-input.json"), "utf8"));
  });

  it("seals for the case owner: real token checked, pack stored, slug returned", async () => {
    const { POST, packs, logs } = setup();
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.json();
    expect(body.slug).toMatch(/^[A-Za-z0-9_-]{22,}$/);
    expect(body.tsa).toBe("www.freetsa.org");
    expect(body.tsaTime).toBe("2026-11-29T11:25:45.000Z");
    expect(body.tsr).toBe(bytesToBase64(FREETSA));
    expect(body.version).toBe(1);
    expect(body.packId).toBe(packs.rows[0].id);
    expect(packs.rows).toHaveLength(1);
    const row = packs.rows[0];
    expect(row).toMatchObject({ case_id: CASE, version: 1, prev_pack_id: null, manifest_sha256: HASH, tsa: "www.freetsa.org", public_slug: body.slug, tsr: body.tsr });
    expect(row.manifest).toEqual(MANIFEST);
    expect((await verifyTimestamp(row.tsr, row.manifest_sha256)).ok).toBe(true);
    // logs carry no manifest, hash, case id or slug
    const logged = JSON.stringify(logs);
    for (const s of [HASH, CASE, body.slug, "receipt-1.png"]) expect(logged).not.toContain(s);
    expect(logs.at(-1)).toMatchObject({ status: 200 });
  });

  it("seal refuses a manifest whose hash doesn't match", async () => {
    const ts = stubTimestamper();
    const { POST, packs } = setup({}, { timestamp: ts });
    const res = await POST(post({ ...valid, sha256: "0".repeat(64) }));
    expect(res.status).toBe(400);
    // a changed manifest under the original hash is refused too
    const res2 = await POST(post({ ...valid, manifest: { ...MANIFEST, sealedAtClient: "2026-11-29T12:00:01.000Z" } }));
    expect(res2.status).toBe(400);
    expect(ts.mock).not.toHaveBeenCalled();
    expect(packs.rows).toHaveLength(0);
  });

  it("seal falls back to DigiCert when FreeTSA times out", async () => {
    const { ts, calls } = realTimestamper({ [PRIMARY]: "hang", [FALLBACK]: "digicert" });
    const { POST, packs } = setup({}, { timestamp: ts });
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(calls).toEqual([PRIMARY, FALLBACK]);
    expect(body.tsa).toBe("DigiCert SHA256 RSA4096 Timestamp Responder 2026 1");
    expect(body.tsr).toBe(bytesToBase64(DIGICERT));
    expect(packs.rows[0].tsa).toBe(body.tsa);
  });

  it("falls back when the primary's reply fails the checks, and 503 when both fail", async () => {
    // FreeTSA answers with a token for a different nonce: refused, DigiCert used
    const f = tsaFetch({ [PRIMARY]: "freetsa", [FALLBACK]: "digicert" });
    let i = 0;
    const ts = createTimestamper({
      tsas: [{ url: PRIMARY }, { url: FALLBACK }],
      fetch: f.fetch,
      timeoutMs: 50,
      nonce: () => (i++ === 0 ? hexToBytes("1111111111111111") : NONCE.slice()),
      now: RECORDED_NOW,
    });
    const a = setup({}, { timestamp: ts });
    const res = await a.POST(post(valid));
    expect(res.status).toBe(200);
    expect((await res.json()).tsa).toMatch(/DigiCert/);

    const both = realTimestamper({ [PRIMARY]: "500", [FALLBACK]: "hang" });
    const b = setup({}, { timestamp: both.ts });
    expect((await b.POST(post(valid))).status).toBe(503);
    expect(b.packs.rows).toHaveLength(0);
  });

  it("refuses a TSA time more than 5 minutes from the server clock and tries the fallback", async () => {
    const pki = await testPki();
    const trust = [{ name: "Test", anchors: [toPem(pki.root.cert)], issuers: [toPem(pki.ca1.cert)], intermediates: [toPem(pki.ca1.cert)], leaves: [] }];
    const now = Date.parse("2026-11-29T12:00:00Z");
    const token = (genTime: number) =>
      makeToken({ tstInfo: makeTstInfo({ sha256Hex: HASH, genTime: new Date(genTime), nonce: NONCE }), signer: pki.leaf1, certs: [pki.leaf1.cert] });
    const run = async (primary: Uint8Array, fallback: Uint8Array) => {
      const calls: string[] = [];
      const fetchFn = (async (url: string) => {
        calls.push(url);
        return reply(url === PRIMARY ? primary : fallback);
      }) as unknown as typeof fetch;
      const ts = createTimestamper({ tsas: [{ url: PRIMARY }, { url: FALLBACK }], fetch: fetchFn, nonce: () => NONCE.slice(), trust, now: () => now });
      const { POST, packs } = setup({}, { timestamp: ts });
      return { res: await POST(post(valid)), calls, packs };
    };
    // primary 6 minutes behind (a backdated or broken clock): refused, the fallback's time is used
    const a = await run(await token(now - 6 * 60_000), await token(now - 2_000));
    expect(a.res.status).toBe(200);
    expect(a.calls).toEqual([PRIMARY, FALLBACK]);
    expect((await a.res.json()).tsaTime).toBe(new Date(now - 2_000).toISOString());
    // both too far ahead: nothing is stored
    const b = await run(await token(now + 6 * 60_000), await token(now + 10 * 60_000));
    expect(b.res.status).toBe(503);
    expect(b.packs.rows).toHaveLength(0);
    // within 5 minutes either way is accepted
    expect((await run(await token(now + 4 * 60_000), await token(now))).res.status).toBe(200);
  });

  it("skips FreeTSA when the global FreeTSA pace says no", async () => {
    const { ts, calls } = realTimestamper({ [PRIMARY]: "freetsa", [FALLBACK]: "digicert" }, async () => false);
    const { POST } = setup({}, { timestamp: ts });
    const res = await POST(post(valid));
    expect(res.status).toBe(200);
    expect(calls).toEqual([FALLBACK]);
  });

  it("logs each attempt's host, outcome and the TSA's refusal reason, nothing from the request", async () => {
    const lines: Record<string, unknown>[] = [];
    const rejection = new pkijs.TimeStampResp({
      status: new pkijs.PKIStatusInfo({ status: 2, failInfo: new asn1js.BitString({ valueHex: new Uint8Array([0, 0, 0x40]).buffer, unusedBits: 6 }) }),
    });
    const fetchFn = (async (url: string) => reply(url === PRIMARY ? new Uint8Array(rejection.toSchema().toBER()) : DIGICERT)) as unknown as typeof fetch;
    const ts = createTimestamper({ tsas: [{ url: PRIMARY }, { url: FALLBACK }], fetch: fetchFn, nonce: () => NONCE.slice(), now: RECORDED_NOW, log: (l) => lines.push(l) });
    const { POST } = setup({}, { timestamp: ts });
    expect((await POST(post(valid))).status).toBe(200);
    expect(lines.map((l) => ({ ...l, ms: undefined }))).toEqual([
      { tsa: "freetsa.example", outcome: "status", reason: "rejection:addInfoNotAvailable", ms: undefined },
      { tsa: "digicert.example", outcome: "ok", ms: undefined },
    ]);
    expect(JSON.stringify(lines)).not.toContain(HASH);
  });

  it("tsaTargets paces FreeTSA wherever it sits in the order, and only FreeTSA", () => {
    const pace = async () => true;
    expect(tsaTargets("http://timestamp.digicert.com", "https://freetsa.org/tsr", pace)).toEqual([
      { url: "http://timestamp.digicert.com" },
      { url: "https://freetsa.org/tsr", pace },
    ]);
    expect(tsaTargets("https://freetsa.org/tsr", "http://timestamp.digicert.com", pace)).toEqual([
      { url: "https://freetsa.org/tsr", pace },
      { url: "http://timestamp.digicert.com" },
    ]);
  });

  it("version 2 references version 1", async () => {
    const packs = memoryPacks();
    const ts = stubTimestamper();
    const { POST } = setup({}, { packs, timestamp: ts });
    expect((await POST(post(valid))).status).toBe(200);
    const v1 = packs.rows[0];
    const v2m: Manifest = {
      ...MANIFEST,
      version: 2,
      prevPackId: v1.id,
      files: [...MANIFEST.files, { kind: "receipt", mime: "image/png", name: "receipt-2.png", sha256: "f".repeat(64), size: 10 }],
    };
    const { sha256 } = await rehash(v2m);
    const res = await POST(post({ caseId: CASE, manifest: v2m, sha256 }));
    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe(2);
    expect(packs.rows[1]).toMatchObject({ version: 2, prev_pack_id: v1.id, manifest_sha256: sha256 });
    expect(ts.mock).toHaveBeenLastCalledWith(sha256);
  });

  it("seal refuses a version that isn't next (409)", async () => {
    const packs = memoryPacks();
    const ts = stubTimestamper();
    const { POST } = setup({}, { packs, timestamp: ts });
    expect((await POST(post(valid))).status).toBe(200);
    const v1 = packs.rows[0];
    ts.mock.mockClear();

    // version 1 again
    const again = await POST(post(valid));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ version: 2, prevPackId: v1.id });
    // version 2 pointing at the wrong previous pack, and version 3
    for (const m of [
      { ...MANIFEST, version: 2, prevPackId: OTHER },
      { ...MANIFEST, version: 2, prevPackId: null },
      { ...MANIFEST, version: 3, prevPackId: v1.id },
    ]) {
      const r = await POST(post({ caseId: CASE, manifest: m, sha256: (await rehash(m)).sha256 }));
      expect(r.status).toBe(409);
    }
    expect(ts.mock).not.toHaveBeenCalled();
    expect(packs.rows).toHaveLength(1);
  });

  it("409 when a concurrent seal took the version first", async () => {
    const packs = memoryPacks();
    const ts = stubTimestamper();
    const racing: PacksStore = { latest: async () => null, insert: async () => ({ conflict: true }) };
    const { POST } = setup({ packs: () => racing }, { packs, timestamp: ts });
    expect((await POST(post(valid))).status).toBe(409);
  });

  it("seal refuses a caseId it doesn't own (403)", async () => {
    const ts = stubTimestamper();
    const { POST, packs } = setup({}, { timestamp: ts });
    const m = { ...MANIFEST, caseId: OTHER };
    const res = await POST(post({ caseId: OTHER, manifest: m, sha256: (await rehash(m)).sha256 }));
    expect(res.status).toBe(403);
    expect(ts.mock).not.toHaveBeenCalled();
    expect(packs.rows).toHaveLength(0);
  });

  it("refuses a manifest for another case than the one named, or for the other country's playbook", async () => {
    const ts = stubTimestamper();
    const { POST } = setup({}, { timestamp: ts });
    const m = { ...MANIFEST, caseId: OTHER };
    expect((await POST(post({ caseId: CASE, manifest: m, sha256: (await rehash(m)).sha256 }))).status).toBe(400);
    const id = { ...MANIFEST, playbookId: "id" as const };
    expect((await POST(post({ caseId: CASE, manifest: id, sha256: (await rehash(id)).sha256 }))).status).toBe(400);
    expect(ts.mock).not.toHaveBeenCalled();
  });

  it("refuses extra keys, raw file names and malformed bodies (400), wrong content type, big bodies (413)", async () => {
    const ts = stubTimestamper();
    const { POST } = setup({}, { timestamp: ts });
    const extra = { ...MANIFEST, note: "Rohan Verma" };
    expect((await POST(post({ caseId: CASE, manifest: extra, sha256: (await rehash(extra)).sha256 }))).status).toBe(400);
    const named = { ...MANIFEST, files: [{ ...MANIFEST.files[0], name: "WhatsApp Chat with Rohan Verma.txt" }] };
    expect((await POST(post({ caseId: CASE, manifest: named, sha256: (await rehash(named)).sha256 }))).status).toBe(400);
    expect((await POST(post({ ...valid, extra: 1 }))).status).toBe(400);
    expect((await POST(post("{not json"))).status).toBe(400);
    expect((await POST(post(valid, { "content-type": "text/plain" }))).status).toBe(400);
    expect(SEAL_MAX_BODY_BYTES).toBe(16 * 1024);
    expect((await POST(post({ ...valid, pad: "x".repeat(17 * 1024) }))).status).toBe(413);
    expect(ts.mock).not.toHaveBeenCalled();
  });

  it("401 without a session, 503 when the session check fails", async () => {
    expect((await setup({ getCaseOwnerForSession: async () => null }).POST(post(valid))).status).toBe(401);
    expect((await setup({ getCaseOwnerForSession: async () => { throw new Error("down"); } }).POST(post(valid))).status).toBe(503);
  });

  it("seal limiter per session", async () => {
    expect(LIMITS.seal).toEqual({ session: 10, ip: 30, duration: 3600 });
    const ts = stubTimestamper();
    const packs = memoryPacks();
    const { POST } = setup({}, { packs, timestamp: ts });

    // refusals before the TSA call are refunded: many bad hashes do not use up the budget
    for (let i = 0; i < 15; i++) expect((await POST(post({ ...valid, sha256: "0".repeat(64) }))).status).toBe(400);

    let prev: string | null = null;
    for (let v = 1; v <= LIMITS.seal.session; v++) {
      const m: Manifest = { ...MANIFEST, version: v, prevPackId: prev };
      const res = await POST(post({ caseId: CASE, manifest: m, sha256: (await rehash(m)).sha256 }));
      expect(res.status, `seal ${v}`).toBe(200);
      prev = packs.rows.at(-1)!.id;
    }
    const m: Manifest = { ...MANIFEST, version: 11, prevPackId: prev };
    const res = await POST(post({ caseId: CASE, manifest: m, sha256: (await rehash(m)).sha256 }));
    expect(res.status).toBe(429);
    expect(ts.mock).toHaveBeenCalledTimes(LIMITS.seal.session);
  });

  it("a TSA failure still counts against the limit (no refund after the TSA call)", async () => {
    const both = realTimestamper({ [PRIMARY]: "500", [FALLBACK]: "500" });
    const { POST } = setup({}, { timestamp: both.ts });
    for (let i = 0; i < LIMITS.seal.session; i++) expect((await POST(post(valid))).status).toBe(503);
    expect((await POST(post(valid))).status).toBe(429);
  });
});

describe("FreeTSA pace (global 1 request/second)", () => {
  it("lets one request per second through, waiting up to the wait budget", async () => {
    const limiter = new RateLimiterMemory({ keyPrefix: "tsa_pace_test", points: 1, duration: 1 });
    const pace = createPacer(limiter, { key: "freetsa", maxWaitMs: 1500 });
    const t0 = Date.now();
    expect(await pace()).toBe(true);
    expect(await pace()).toBe(true); // waited for the next 1 s window
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    const noWait = createPacer(limiter, { key: "freetsa", maxWaitMs: 0 });
    expect(await noWait()).toBe(false); // busy and no wait budget: the caller goes to the fallback TSA
  }, 5000);
});

async function rehash(m: Manifest) {
  return { sha256: await manifestSha256(m) };
}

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
