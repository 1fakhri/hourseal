import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { bytesToBase64 } from "./bytes";
import type { TsaTrust } from "./certs";
import { parseTimeStampResp, SHA256_OID } from "./request";
import { signatureAlgorithmProblem, verifyTimestamp } from "./verify";
import { KP_CODE_SIGNING, KP_TIME_STAMPING, keyPair, makeCert, makeToken, makeTstInfo, rdn, testPki, toPem } from "./testing/forge";

const dir = resolve(import.meta.dirname, "__fixtures__");
const FREETSA = new Uint8Array(readFileSync(resolve(dir, "freetsa.tsr")));
const DIGICERT = new Uint8Array(readFileSync(resolve(dir, "digicert.tsr")));
const HASH = readFileSync(resolve(dir, "sealed-input.sha256"), "utf8").trim();
const AT = new Date("2026-11-29T10:00:00Z");
const b64 = bytesToBase64;

const pki = await testPki();
// the test authority: its TSA leaves must be issued by CA 1
const trust = (over: Partial<TsaTrust> = {}): TsaTrust[] => [
  { name: "Test", anchors: [toPem(pki.root.cert)], issuers: [toPem(pki.ca1.cert)], intermediates: [toPem(pki.ca1.cert)], leaves: [], ...over },
];
const tst = () => makeTstInfo({ sha256Hex: HASH, genTime: AT });

describe("issuer pinning", () => {
  it("accepts a token from a TSA leaf issued by the bundled issuing CA", async () => {
    const tsr = await makeToken({ tstInfo: tst(), signer: pki.leaf1, certs: [pki.leaf1.cert] });
    const r = await verifyTimestamp(b64(tsr), HASH, { trust: trust() });
    expect(r.reason).toBeUndefined();
    expect(r).toMatchObject({ ok: true, tsa: "Test TSA 1", authority: "Test" });
  });

  it("refuses a leaf that chains to the same root through a different intermediate", async () => {
    // the token carries its own intermediate (CA 2, a valid CA under the trusted root)
    const tsr = await makeToken({ tstInfo: tst(), signer: pki.leaf2, certs: [pki.leaf2.cert, pki.ca2.cert] });
    const r = await verifyTimestamp(b64(tsr), HASH, { trust: trust() });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/does not chain|issuing CA/);
    // even when CA 2 is a known intermediate, it is not a pinned issuer for this authority
    const r2 = await verifyTimestamp(b64(tsr), HASH, { trust: trust({ intermediates: [toPem(pki.ca1.cert), toPem(pki.ca2.cert)] }) });
    expect(r2.ok).toBe(false);
    expect(r2.reason).toMatch(/issuing CA/);
  });

  it("builds the path only from bundled intermediates, never the token's", async () => {
    const tsr = await makeToken({ tstInfo: tst(), signer: pki.leaf1, certs: [pki.leaf1.cert, pki.ca1.cert] });
    const r = await verifyTimestamp(b64(tsr), HASH, { trust: trust({ intermediates: [] }) });
    expect(r.ok).toBe(false);
  });

  it("the real DigiCert token is pinned to the bundled 2025 CA1 intermediate", async () => {
    expect((await verifyTimestamp(b64(DIGICERT), HASH)).ok).toBe(true);
    const { BUNDLED_TRUST } = await import("./certs");
    const dc = BUNDLED_TRUST.find((t) => t.name === "DigiCert")!;
    // a DigiCert entry pinned to another issuer refuses the same token
    const r = await verifyTimestamp(b64(DIGICERT), HASH, { trust: [{ ...dc, issuers: [dc.anchors[0]] }] });
    expect(r.ok).toBe(false);
  });
});

describe("forgeries and missing protections", () => {
  it("flipping one byte of the signature fails signature verification", async () => {
    const { signedData } = parseTimeStampResp(DIGICERT);
    const sig = signedData.signerInfos[0].signature.valueBlock.valueHexView;
    const at = indexOf(DIGICERT, sig);
    expect(at).toBeGreaterThan(0);
    const bad = DIGICERT.slice();
    bad[at + 100] ^= 0x01;
    const r = await verifyTimestamp(b64(bad), HASH);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/signature does not verify/);
  });

  it("a self-signed forgery copying FreeTSA's issuer and serial does not chain", async () => {
    const { signedData } = parseTimeStampResp(FREETSA);
    const real = signedData.certificates!.find(
      (c): c is pkijs.Certificate => c instanceof pkijs.Certificate && c.subject.typesAndValues.some((t) => t.value.valueBlock.value === "www.freetsa.org" && t.type === "2.5.4.3") && !c.issuer.isEqual(c.subject),
    )!;
    const keys = await keyPair();
    // same subject, issuer and serial as the real TSA cert, critical timeStamping EKU, signed by our own key
    const forged = await makeCert({ subject: real.subject, issuerName: real.issuer, serialNumber: real.serialNumber, keys });
    const tstInfo = signedData.encapContentInfo.eContent!.getValue(); // the real TSTInfo: real time, real imprint
    const tsr = await makeToken({ tstInfo, signer: { cert: forged.cert, key: keys.privateKey }, certs: [forged.cert], ess: "v1" });
    const r = await verifyTimestamp(b64(tsr), HASH);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/does not chain/);
  });

  it("refuses a token without the ESS signing-certificate attribute, or naming another certificate", async () => {
    const none = await makeToken({ tstInfo: tst(), signer: pki.leaf1, certs: [pki.leaf1.cert], ess: "none" });
    const r = await verifyTimestamp(b64(none), HASH, { trust: trust() });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/signing certificate/);
    const other = await makeToken({ tstInfo: tst(), signer: pki.leaf1, certs: [pki.leaf1.cert], essCert: pki.ca1.cert });
    expect((await verifyTimestamp(b64(other), HASH, { trust: trust() })).reason).toMatch(/different certificate/);
    const v1 = await makeToken({ tstInfo: tst(), signer: pki.leaf1, certs: [pki.leaf1.cert], ess: "v1" });
    expect((await verifyTimestamp(b64(v1), HASH, { trust: trust() })).ok).toBe(true);
  });

  it("refuses a leaf without a critical timeStamping-only EKU", async () => {
    for (const eku of [
      { purposes: [KP_TIME_STAMPING], critical: false },
      { purposes: [KP_CODE_SIGNING], critical: true },
      { purposes: [KP_TIME_STAMPING, KP_CODE_SIGNING], critical: true },
      null,
    ]) {
      const leaf = await makeCert({ subject: rdn("Test TSA odd EKU"), issuer: pki.ca1, eku });
      const tsr = await makeToken({ tstInfo: tst(), signer: leaf, certs: [leaf.cert] });
      const r = await verifyTimestamp(b64(tsr), HASH, { trust: trust() });
      expect(r.ok, JSON.stringify(eku)).toBe(false);
      expect(r.reason).toMatch(/time-stamping certificate/);
    }
  });

  it("refuses a token signed outside the leaf's validity", async () => {
    const tsr = await makeToken({ tstInfo: makeTstInfo({ sha256Hex: HASH, genTime: new Date("2031-01-01T00:00:00Z") }), signer: pki.leaf1, certs: [pki.leaf1.cert] });
    expect((await verifyTimestamp(b64(tsr), HASH, { trust: trust() })).ok).toBe(false);
  });
});

describe("signature algorithm check", () => {
  const alg = (algorithmId: string, algorithmParams?: unknown) =>
    new pkijs.AlgorithmIdentifier({ algorithmId, ...(algorithmParams ? { algorithmParams } : {}) });
  const sha = (oid: string) => new pkijs.AlgorithmIdentifier({ algorithmId: oid, algorithmParams: new asn1js.Null() });
  const pss = (hash?: string, mgfHash?: string) =>
    new pkijs.RSASSAPSSParams({
      ...(hash ? { hashAlgorithm: sha(hash) } : {}),
      ...(mgfHash ? { maskGenAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: "1.2.840.113549.1.1.8", algorithmParams: sha(mgfHash).toSchema() }) } : {}),
      saltLength: 32,
    }).toSchema();
  const SHA1 = "1.3.14.3.2.26";
  const SHA384 = "2.16.840.1.101.3.4.2.2";

  it("refuses RSASSA-PSS that defaults to SHA-1, accepts PSS with SHA-2", () => {
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10"))).toMatch(/SHA-1|PSS/);
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10", new asn1js.Sequence()))).toMatch(/SHA-1|PSS/); // all defaults
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10", pss(SHA1, SHA1)))).toBeDefined();
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10", pss(SHA256_OID)))).toBeDefined(); // MGF1 defaults to SHA-1
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10", pss(SHA256_OID, SHA1)))).toBeDefined();
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10", pss(SHA256_OID, SHA256_OID)))).toBeUndefined();
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.10", pss(SHA384, SHA384)))).toBeUndefined();
  });

  it("refuses SHA-1 signature algorithms, accepts SHA-2 RSA and ECDSA", () => {
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.5"))).toBeDefined(); // sha1WithRSAEncryption
    expect(signatureAlgorithmProblem(alg("1.2.840.10045.4.1"))).toBeDefined(); // ecdsa-with-SHA1
    expect(signatureAlgorithmProblem(alg("1.2.840.113549.1.1.11"))).toBeUndefined();
    expect(signatureAlgorithmProblem(alg("1.2.840.10045.4.3.4"))).toBeUndefined();
  });
});


function indexOf(hay: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
