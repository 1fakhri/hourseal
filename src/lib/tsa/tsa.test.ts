import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { bytesToBase64, bytesToHex, hexToBytes } from "./bytes";
import { BUNDLED_FILES, BUNDLED_TRUST } from "./certs";
import { buildTimeStampReq, checkTimeStampResp, requestTimestamp, SHA256_OID, TsaError } from "./request";
import { verifyTimestamp } from "./verify";

const dir = resolve(import.meta.dirname, "__fixtures__");
const read = (f: string) => new Uint8Array(readFileSync(resolve(dir, f)));
const FREETSA = read("freetsa.tsr");
const DIGICERT = read("digicert.tsr");
const FREETSA_SHA512 = read("freetsa-sha512.tsr");
const INPUT = read("sealed-input.json");
const HASH = readFileSync(resolve(dir, "sealed-input.sha256"), "utf8").trim();
const NONCE = hexToBytes("20479e91e363bf04"); // the nonce sent when the fixtures were recorded
const b64 = bytesToBase64;

describe("fixtures", () => {
  it("the recorded hash is the SHA-256 of the recorded input", () => {
    expect(createHash("sha256").update(INPUT).digest("hex")).toBe(HASH);
  });

  it("certs.ts carries exactly the bundled .crt files", () => {
    for (const [file, pem] of Object.entries(BUNDLED_FILES)) {
      const onDisk = readFileSync(resolve(import.meta.dirname, "certs", file), "utf8").replace(/\r\n/g, "\n");
      expect(pem.trim(), file).toBe(onDisk.trim());
    }
    expect(Object.keys(BUNDLED_FILES).sort()).toEqual(
      ["digicert-g4-timestamping-2025-ca1.crt", "digicert-trusted-root-g4.crt", "freetsa-root.crt", "freetsa-tsa.crt"],
    );
  });

  it("verify.ts uses no Node-only API (it runs in the browser)", () => {
    for (const f of ["verify.ts", "request.ts", "bytes.ts", "certs.ts"]) {
      const src = readFileSync(resolve(import.meta.dirname, f), "utf8");
      expect(src, f).not.toMatch(/from "node:|require\(|\bBuffer\b|process\./);
    }
  });
});

describe("verifyTimestamp", () => {
  it("verifies the recorded FreeTSA token", async () => {
    const r = await verifyTimestamp(b64(FREETSA), HASH);
    expect(r.reason).toBeUndefined();
    expect(r.ok).toBe(true);
    expect(r.tsa).toBe("www.freetsa.org");
    expect(r.tsaTime?.toISOString()).toBe("2026-11-29T11:25:45.000Z");
  });

  it("verifies the recorded DigiCert token", async () => {
    const r = await verifyTimestamp(b64(DIGICERT), HASH);
    expect(r.reason).toBeUndefined();
    expect(r.ok).toBe(true);
    expect(r.tsa).toBe("DigiCert SHA256 RSA4096 Timestamp Responder 2026 1");
    expect(r.tsaTime?.toISOString()).toBe("2026-11-29T11:25:46.000Z");
  });

  it("fails when the hash differs", async () => {
    const other = HASH.slice(0, -1) + (HASH.endsWith("0") ? "1" : "0");
    const r = await verifyTimestamp(b64(FREETSA), other);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/hash/i);
    expect(r.tsaTime).toBeUndefined();
  });

  it("rejects a token whose imprint isn't SHA-256", async () => {
    // a real, validly signed FreeTSA token over the same input, but with a SHA-512 imprint
    const sha512 = createHash("sha512").update(INPUT).digest("hex");
    const r = await verifyTimestamp(b64(FREETSA_SHA512), HASH);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/SHA-256/);
    // and the SHA-512 hex is not accepted in place of the SHA-256 one either
    expect((await verifyTimestamp(b64(FREETSA_SHA512), sha512)).ok).toBe(false);
  });

  it("fails when a byte of the signed time is changed", async () => {
    const tampered = FREETSA.slice();
    const at = indexOf(tampered, new TextEncoder().encode("20261129112545Z"));
    expect(at).toBeGreaterThan(0);
    tampered[at + 3] = "7".charCodeAt(0); // 2026 -> 2027
    const r = await verifyTimestamp(b64(tampered), HASH);
    expect(r.ok).toBe(false);
  });

  it("fails when the token does not chain to a bundled root", async () => {
    const freeOnly = BUNDLED_TRUST.filter((t) => t.name === "FreeTSA");
    const r = await verifyTimestamp(b64(DIGICERT), HASH, { trust: freeOnly });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/certificate/i);
  });

  it("fails on garbage, an empty string and a bad hash argument", async () => {
    expect((await verifyTimestamp("not base64!!", HASH)).ok).toBe(false);
    expect((await verifyTimestamp("", HASH)).ok).toBe(false);
    expect((await verifyTimestamp(b64(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x00])), HASH)).ok).toBe(false);
    expect((await verifyTimestamp(b64(FREETSA), "xyz")).ok).toBe(false);
    expect((await verifyTimestamp(b64(FREETSA), HASH.toUpperCase())).ok).toBe(true); // hex case does not matter
  });
});

describe("TimeStampReq", () => {
  it("asks for a SHA-256 imprint of the hash bytes, a 64-bit nonce and the certificate", () => {
    const { der, nonce } = buildTimeStampReq(HASH);
    const req = pkijs.TimeStampReq.fromBER(der.slice().buffer);
    expect(req.version).toBe(1);
    expect(req.messageImprint.hashAlgorithm.algorithmId).toBe(SHA256_OID);
    expect(bytesToHex(req.messageImprint.hashedMessage.valueBlock.valueHexView)).toBe(HASH);
    expect(req.certReq).toBe(true);
    expect(nonce.byteLength).toBe(8);
    expect(nonce[0]).toBeGreaterThan(0);
    expect(nonce[0]).toBeLessThan(0x80); // positive INTEGER, no leading zero byte
    expect(bytesToHex(req.nonce!.valueBlock.valueHexView)).toBe(bytesToHex(nonce));
    expect(bytesToHex(buildTimeStampReq(HASH).nonce)).not.toBe(bytesToHex(nonce));
  });

  it("refuses a hash that is not 64 hex characters", () => {
    expect(() => buildTimeStampReq("abc")).toThrow();
  });
});

describe("checkTimeStampResp", () => {
  it("accepts the recorded reply for its hash and nonce", () => {
    expect(checkTimeStampResp(FREETSA, HASH, NONCE).genTime.toISOString()).toBe("2026-11-29T11:25:45.000Z");
    expect(checkTimeStampResp(DIGICERT, HASH, NONCE).genTime.toISOString()).toBe("2026-11-29T11:25:46.000Z");
  });

  it("refuses a nonce mismatch, an imprint mismatch, a SHA-512 imprint and a rejection", () => {
    const code = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof TsaError ? e.code : "other";
      }
      return "none";
    };
    expect(code(() => checkTimeStampResp(FREETSA, HASH, hexToBytes("20479e91e363bf05")))).toBe("nonce");
    expect(code(() => checkTimeStampResp(FREETSA, "0".repeat(64), NONCE))).toBe("imprint");
    expect(code(() => checkTimeStampResp(FREETSA_SHA512, HASH, hexToBytes("40942703e1ca66ff")))).toBe("imprint");
    const rejection = new pkijs.TimeStampResp({ status: new pkijs.PKIStatusInfo({ status: 2 }) });
    expect(code(() => checkTimeStampResp(new Uint8Array(rejection.toSchema().toBER()), HASH, NONCE))).toBe("status");
    expect(code(() => checkTimeStampResp(new Uint8Array([1, 2, 3]), HASH, NONCE))).toBe("parse");
  });

  it("says why a TSA refused: its PKIStatus and failure bits, never the reply's text or our hash", () => {
    // FreeTSA since 6 Dec 2026: status 2 (rejection), failInfo addInfoNotAvailable, "Error during serial number generation."
    const failInfo = new asn1js.BitString({ valueHex: new Uint8Array([0, 0, 0x40]).buffer, unusedBits: 6 });
    const rejection = new pkijs.TimeStampResp({ status: new pkijs.PKIStatusInfo({ status: 2, failInfo, statusStrings: [new asn1js.Utf8String({ value: "Error during serial number generation." })] }) });
    try {
      checkTimeStampResp(new Uint8Array(rejection.toSchema().toBER()), HASH, NONCE);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(TsaError);
      expect((e as TsaError).code).toBe("status");
      expect((e as TsaError).reason).toBe("rejection:addInfoNotAvailable");
    }
    const plain = new pkijs.TimeStampResp({ status: new pkijs.PKIStatusInfo({ status: 5 }) });
    try {
      checkTimeStampResp(new Uint8Array(plain.toSchema().toBER()), HASH, NONCE);
    } catch (e) {
      expect((e as TsaError).reason).toBe("revocationNotification");
    }
  });
});

describe("requestTimestamp", () => {
  const reply = (body: Uint8Array, init: ResponseInit = {}) =>
    new Response(body.slice(), { status: 200, headers: { "content-type": "application/timestamp-reply" }, ...init });

  it("POSTs an application/timestamp-query and checks the reply", async () => {
    let sent: { url: string; type: string | null; body: Uint8Array } | undefined;
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent = { url, type: new Headers(init.headers).get("content-type"), body: new Uint8Array(init.body as ArrayBuffer) };
      return reply(FREETSA);
    }) as unknown as typeof fetch;
    const r = await requestTimestamp("https://tsa.example/tsr", HASH, { fetch: fetchFn, nonce: NONCE });
    expect(sent?.url).toBe("https://tsa.example/tsr");
    expect(sent?.type).toBe("application/timestamp-query");
    expect(pkijs.TimeStampReq.fromBER(sent!.body.slice().buffer).certReq).toBe(true);
    expect(r.genTime.toISOString()).toBe("2026-11-29T11:25:45.000Z");
    expect(bytesToHex(r.tsr)).toBe(bytesToHex(FREETSA));
  });

  it("times out", async () => {
    const hang = ((_u: string, init: RequestInit) =>
      new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason)))) as unknown as typeof fetch;
    await expect(requestTimestamp("https://tsa.example/tsr", HASH, { fetch: hang, nonce: NONCE, timeoutMs: 30 })).rejects.toMatchObject({ code: "timeout" });
  });

  it("refuses a reply over the size cap and a non-200", async () => {
    const big = (async () => reply(new Uint8Array(70 * 1024))) as unknown as typeof fetch;
    await expect(requestTimestamp("https://tsa.example/tsr", HASH, { fetch: big, nonce: NONCE })).rejects.toMatchObject({ code: "too_large" });
    const e500 = (async () => reply(FREETSA, { status: 500 })) as unknown as typeof fetch;
    await expect(requestTimestamp("https://tsa.example/tsr", HASH, { fetch: e500, nonce: NONCE })).rejects.toMatchObject({ code: "http" });
  });
});


function indexOf(hay: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
