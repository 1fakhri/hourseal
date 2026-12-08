// RFC 3161 client: build a TimeStampReq for a SHA-256 hash, send it, and check the reply against
// what we asked for (status granted, same imprint, same nonce). The signature and certificate
// chain are checked separately by verifyTimestamp. No Node-only APIs: this also runs in a browser.
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { equalBytes, hexToBytes, toArrayBuffer } from "./bytes";

export const SHA256_OID = "2.16.840.1.101.3.4.2.1";
export const ID_SIGNED_DATA = "1.2.840.113549.1.7.2";
export const ID_CT_TSTINFO = "1.2.840.113549.1.9.16.1.4";

export const TSA_TIMEOUT_MS = 8_000;
export const TSA_MAX_REPLY_BYTES = 64 * 1024;

export type TsaErrorCode = "timeout" | "network" | "http" | "too_large" | "parse" | "status" | "imprint" | "nonce" | "signature";

export class TsaError extends Error {
  /** why, in the TSA's own terms (a "status" refusal: its PKIStatus and failure bits); never request data */
  public readonly reason?: string;
  constructor(public readonly code: TsaErrorCode, message: string = code, reason?: string) {
    super(message);
    if (reason) this.reason = reason;
  }
}

// RFC 3161 PKIStatus and PKIFailureInfo names
const PKI_STATUS = ["granted", "grantedWithMods", "rejection", "waiting", "revocationWarning", "revocationNotification"];
const FAIL_INFO: Record<number, string> = {
  0: "badAlg",
  2: "badRequest",
  5: "badDataFormat",
  14: "timeNotAvailable",
  15: "unacceptedPolicy",
  16: "unacceptedExtension",
  17: "addInfoNotAvailable",
  25: "systemFailure",
};

/** "rejection:addInfoNotAvailable": the refusal's status and its set failure bits (bit 0 is the first byte's high bit). */
function refusalReason(status: number, failInfo: Uint8Array | undefined): string {
  const bits: string[] = [];
  failInfo?.forEach((byte, i) => {
    for (let b = 0; b < 8; b++) if (byte & (0x80 >> b)) bits.push(FAIL_INFO[i * 8 + b] ?? `bit${i * 8 + b}`);
  });
  return [PKI_STATUS[status] ?? `status${status}`, ...bits].join(":");
}

const HASH_RE = /^[0-9a-fA-F]{64}$/;

function hashBytes(sha256Hex: string): Uint8Array {
  if (!HASH_RE.test(sha256Hex)) throw new Error("expected a SHA-256 hash as 64 hex characters");
  return hexToBytes(sha256Hex.toLowerCase());
}

/** 8 random bytes as a positive INTEGER with no leading zero byte (first byte 0x01..0x7f). */
export function randomNonce(): Uint8Array {
  const n = crypto.getRandomValues(new Uint8Array(8));
  n[0] = (n[0] & 0x7f) || 0x01;
  return n;
}

/** DER TimeStampReq: v1, SHA-256 messageImprint of the hash bytes, nonce, certReq: true, no policy. */
export function buildTimeStampReq(sha256Hex: string, nonce: Uint8Array = randomNonce()): { der: Uint8Array; nonce: Uint8Array } {
  const req = new pkijs.TimeStampReq({
    version: 1,
    messageImprint: new pkijs.MessageImprint({
      hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: SHA256_OID, algorithmParams: new asn1js.Null() }),
      hashedMessage: new asn1js.OctetString({ valueHex: toArrayBuffer(hashBytes(sha256Hex)) }),
    }),
    nonce: new asn1js.Integer({ valueHex: toArrayBuffer(nonce) }),
    certReq: true,
  });
  return { der: new Uint8Array(req.toSchema().toBER()), nonce };
}

const stripZeros = (b: Uint8Array) => {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  return b.subarray(i);
};

export type ParsedToken = { signedData: pkijs.SignedData; tstInfo: pkijs.TSTInfo };

/** Parse a DER TimeStampResp down to its SignedData and TSTInfo. Throws TsaError. */
export function parseTimeStampResp(der: Uint8Array): ParsedToken {
  let resp: pkijs.TimeStampResp;
  try {
    resp = pkijs.TimeStampResp.fromBER(toArrayBuffer(der));
  } catch {
    throw new TsaError("parse", "not a time-stamp response");
  }
  const status = resp.status.status;
  if (status !== 0 && status !== 1) {
    throw new TsaError("status", "the TSA did not grant the request", refusalReason(status, resp.status.failInfo?.valueBlock.valueHexView));
  }
  const token = resp.timeStampToken;
  if (!token || token.contentType !== ID_SIGNED_DATA) throw new TsaError("parse", "no time-stamp token");
  let signedData: pkijs.SignedData;
  let tstInfo: pkijs.TSTInfo;
  try {
    signedData = new pkijs.SignedData({ schema: token.content });
    if (signedData.encapContentInfo.eContentType !== ID_CT_TSTINFO || !signedData.encapContentInfo.eContent) {
      throw new Error("not TSTInfo");
    }
    tstInfo = pkijs.TSTInfo.fromBER(signedData.encapContentInfo.eContent.getValue());
  } catch {
    throw new TsaError("parse", "the token does not hold a TSTInfo");
  }
  return { signedData, tstInfo };
}

/** Throws TsaError("imprint") unless the token time-stamps exactly this SHA-256 hash. */
export function checkImprint(tstInfo: pkijs.TSTInfo, sha256Hex: string): void {
  if (tstInfo.messageImprint.hashAlgorithm.algorithmId !== SHA256_OID) {
    throw new TsaError("imprint", "the token's hash algorithm is not SHA-256");
  }
  const got = tstInfo.messageImprint.hashedMessage.valueBlock.valueHexView;
  if (!equalBytes(got, hashBytes(sha256Hex))) throw new TsaError("imprint", "the token is for a different hash");
}

/**
 * Check a TSA reply against our request: granted, a TSTInfo whose imprint is SHA-256 of exactly
 * this hash, and our nonce echoed back. Does NOT check the signature (verifyTimestamp does).
 */
export function checkTimeStampResp(der: Uint8Array, sha256Hex: string, nonce: Uint8Array): { genTime: Date } {
  const { tstInfo } = parseTimeStampResp(der);
  checkImprint(tstInfo, sha256Hex);
  const echoed = tstInfo.nonce?.valueBlock.valueHexView;
  if (!echoed || !equalBytes(stripZeros(echoed), stripZeros(nonce))) throw new TsaError("nonce", "the nonce does not match");
  return { genTime: tstInfo.genTime };
}

export type RequestOptions = {
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  nonce?: Uint8Array;
};

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) throw new TsaError("too_large");
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new TsaError("too_large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** POST a TimeStampReq to one TSA and check its reply. Throws TsaError. */
export async function requestTimestamp(
  url: string,
  sha256Hex: string,
  opts: RequestOptions = {},
): Promise<{ tsr: Uint8Array; genTime: Date }> {
  const { der, nonce } = buildTimeStampReq(sha256Hex, opts.nonce);
  const signal = AbortSignal.timeout(opts.timeoutMs ?? TSA_TIMEOUT_MS);
  const doFetch = opts.fetch ?? fetch;
  let tsr: Uint8Array;
  try {
    const res = await doFetch(url, {
      method: "POST",
      headers: { "content-type": "application/timestamp-query", accept: "application/timestamp-reply" },
      body: toArrayBuffer(der),
      signal,
      redirect: "error",
      cache: "no-store",
    });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {});
      throw new TsaError("http", `TSA answered ${res.status}`);
    }
    tsr = await readCapped(res, opts.maxBytes ?? TSA_MAX_REPLY_BYTES);
  } catch (e) {
    if (e instanceof TsaError) throw e;
    if (signal.aborted) throw new TsaError("timeout");
    throw new TsaError("network");
  }
  return { tsr, genTime: checkTimeStampResp(tsr, sha256Hex, nonce).genTime };
}

