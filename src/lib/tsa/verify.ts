// Offline verification of an RFC 3161 time-stamp token against the bundled TSA certificates.
// Runs in the browser (the verify page) and in Node: WebCrypto through pkijs's engine, no Node APIs.
//
// ok: true means all of the following hold:
//  1. the reply is a granted TimeStampResp holding a SignedData whose content is a TSTInfo;
//  2. the TSTInfo's messageImprint uses SHA-256 and equals `expectedSha256`;
//  3. there is exactly one signer; its signed attributes carry content-type = id-ct-TSTInfo and a
//     message-digest equal to the digest of the TSTInfo bytes (SHA-256/384/512 only);
//  4. the signature over the signed attributes verifies with the signer certificate's public key
//     (RSA, RSA-PSS or ECDSA, SHA-256/384/512 only; PSS parameters must name SHA-2 for both the
//     hash and MGF1, since absent parameters default to SHA-1);
//  5. the signing-certificate attribute (ESS, v1 or v2) names that same certificate by hash;
//  6. the signer certificate has extended key usage id-kp-timeStamping only, marked critical;
//  7. issuer pinning: the signer certificate's direct issuer is one of the bundled `issuers` of an
//     authority (FreeTSA: its root; DigiCert: its 2025 timestamping CA, not any CA under the broad
//     DigiCert root), and the path, built ONLY from that authority's bundled certificates plus the
//     signer, verifies (every signature, every certificate valid at genTime) up to its bundled root.
//     The token's own CA certificates are never used; no system or browser store is used.
// Not checked: revocation (no CRL/OCSP: offline). The time is the TSA's own signed claim.
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { base64ToBytes, equalBytes, toArrayBuffer } from "./bytes";
import { BUNDLED_TRUST, type TsaTrust } from "./certs";
import { checkImprint, ID_CT_TSTINFO, parseTimeStampResp, TsaError } from "./request";

export type VerifyResult = { ok: boolean; tsaTime?: Date; tsa?: string; authority?: string; reason?: string };
export type VerifyOptions = { trust?: TsaTrust[] };

const ATTR_CONTENT_TYPE = "1.2.840.113549.1.9.3";
const ATTR_MESSAGE_DIGEST = "1.2.840.113549.1.9.4";
const ATTR_SIGNING_CERT_V1 = "1.2.840.113549.1.9.16.2.12";
const ATTR_SIGNING_CERT_V2 = "1.2.840.113549.1.9.16.2.47";
const EKU = "2.5.29.37";
const KP_TIME_STAMPING = "1.3.6.1.5.5.7.3.8";
const CN = "2.5.4.3";
const DIGESTS: Record<string, string> = {
  "2.16.840.1.101.3.4.2.1": "SHA-256",
  "2.16.840.1.101.3.4.2.2": "SHA-384",
  "2.16.840.1.101.3.4.2.3": "SHA-512",
};
const SHA1_OID = "1.3.14.3.2.26";
const RSA_PSS = "1.2.840.113549.1.1.10";
const MGF1 = "1.2.840.113549.1.1.8";
// Signature algorithms accepted for the token signature (no SHA-1 based ones). PSS is checked apart.
const SIGNATURE_ALGS = new Set([
  "1.2.840.113549.1.1.1", // rsaEncryption (hash from the signer's digest algorithm, SHA-2 only)
  "1.2.840.113549.1.1.11", // sha256WithRSAEncryption
  "1.2.840.113549.1.1.12", // sha384WithRSAEncryption
  "1.2.840.113549.1.1.13", // sha512WithRSAEncryption
  "1.2.840.10045.4.3.2", // ecdsa-with-SHA256
  "1.2.840.10045.4.3.3", // ecdsa-with-SHA384
  "1.2.840.10045.4.3.4", // ecdsa-with-SHA512
]);

/**
 * Why a token signature algorithm is not accepted, or undefined when it is. RSASSA-PSS must name
 * SHA-256/384/512 explicitly for both its hash and its MGF1 hash: absent parameters (or an absent
 * field) default to SHA-1 (RFC 4055).
 */
export function signatureAlgorithmProblem(alg: pkijs.AlgorithmIdentifier): string | undefined {
  if (alg.algorithmId !== RSA_PSS) return SIGNATURE_ALGS.has(alg.algorithmId) ? undefined : "unsupported signature algorithm";
  if (!alg.algorithmParams || !(alg.algorithmParams instanceof asn1js.Sequence)) return "RSASSA-PSS without parameters defaults to SHA-1";
  let params: pkijs.RSASSAPSSParams;
  try {
    params = new pkijs.RSASSAPSSParams({ schema: alg.algorithmParams });
  } catch {
    return "malformed RSASSA-PSS parameters";
  }
  // pkijs fills absent fields with the SHA-1 defaults, so a missing hash shows up as SHA-1 here
  if (!DIGESTS[params.hashAlgorithm.algorithmId]) return "RSASSA-PSS hash is not SHA-256/384/512 (absent means SHA-1)";
  if (params.maskGenAlgorithm.algorithmId !== MGF1) return "RSASSA-PSS mask generation is not MGF1";
  let mgfHash: string | undefined;
  try {
    mgfHash = new pkijs.AlgorithmIdentifier({ schema: params.maskGenAlgorithm.algorithmParams }).algorithmId;
  } catch {
    return "malformed RSASSA-PSS MGF1 parameters";
  }
  if (!mgfHash || !DIGESTS[mgfHash]) return "RSASSA-PSS MGF1 hash is not SHA-256/384/512 (absent means SHA-1)";
  return undefined;
}

class VerifyFail extends Error {}
const fail = (reason: string): never => {
  throw new VerifyFail(reason);
};

function pemToCert(pem: string): pkijs.Certificate {
  const b64 = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return pkijs.Certificate.fromBER(toArrayBuffer(base64ToBytes(b64)));
}

type Authority = { name: string; anchors: pkijs.Certificate[]; issuers: pkijs.Certificate[]; intermediates: pkijs.Certificate[]; leaves: pkijs.Certificate[] };
const parsed = new WeakMap<TsaTrust[], Authority[]>();
function trustOf(trust: TsaTrust[]): Authority[] {
  let p = parsed.get(trust);
  if (!p) {
    p = trust.map((t) => ({
      name: t.name,
      anchors: t.anchors.map(pemToCert),
      issuers: t.issuers.map(pemToCert),
      intermediates: t.intermediates.map(pemToCert),
      leaves: t.leaves.map(pemToCert),
    }));
    parsed.set(trust, p);
  }
  return p;
}

const der = (c: pkijs.Certificate) => new Uint8Array(c.toSchema().toBER());
const sameCert = (a: pkijs.Certificate, b: pkijs.Certificate) => equalBytes(der(a), der(b));

function commonName(c: pkijs.Certificate): string | undefined {
  const tv = c.subject.typesAndValues.find((t) => t.type === CN);
  const v = tv?.value.valueBlock.value;
  return typeof v === "string" ? v : undefined;
}

function findSigner(si: pkijs.SignerInfo, pool: pkijs.Certificate[]): pkijs.Certificate | undefined {
  if (si.sid instanceof pkijs.IssuerAndSerialNumber) {
    const sid = si.sid;
    return pool.find((c) => c.issuer.isEqual(sid.issuer) && c.serialNumber.isEqual(sid.serialNumber));
  }
  // [0] SubjectKeyIdentifier (RFC 5652 5.3): the certificate's subjectKeyIdentifier extension.
  // Whichever certificate matches, the ESS signing-certificate check below must name it by hash.
  const sid = si.sid as asn1js.Constructed | asn1js.Primitive;
  const keyId = sid.idBlock.isConstructed
    ? ((sid as asn1js.Constructed).valueBlock.value[0] as asn1js.OctetString).valueBlock.valueHexView
    : (sid as asn1js.Primitive).valueBlock.valueHexView;
  return pool.find((c) => {
    const ski = c.extensions?.find((e) => e.extnID === "2.5.29.14")?.parsedValue as asn1js.OctetString | undefined;
    return !!ski && equalBytes(ski.valueBlock.valueHexView, keyId);
  });
}

function attr(si: pkijs.SignerInfo, type: string): pkijs.Attribute | undefined {
  const all = si.signedAttrs?.attributes.filter((a) => a.type === type) ?? [];
  if (all.length > 1) fail(`the signed attribute ${type} appears more than once`);
  return all[0];
}

/** ESS signing-certificate (v2, else v1): the first ESSCertID's hash must be the signer certificate's. */
async function checkSigningCertificate(si: pkijs.SignerInfo, signer: pkijs.Certificate, engine: pkijs.ICryptoEngine) {
  const v2 = attr(si, ATTR_SIGNING_CERT_V2);
  const v1 = attr(si, ATTR_SIGNING_CERT_V1);
  const a = v2 ?? v1;
  if (!a || a.values.length !== 1) fail("the token does not name its signing certificate (ESS signing-certificate attribute)");
  try {
    const certs = (a!.values[0] as asn1js.Sequence).valueBlock.value[0] as asn1js.Sequence;
    const first = certs.valueBlock.value[0] as asn1js.Sequence;
    const parts = first.valueBlock.value;
    let alg = v2 ? "SHA-256" : "SHA-1"; // ESSCertIDv2 defaults to SHA-256; ESSCertID is SHA-1
    let hashEl = parts[0];
    if (v2 && parts[0] instanceof asn1js.Sequence) {
      const oid = (parts[0].valueBlock.value[0] as asn1js.ObjectIdentifier).valueBlock.toString();
      alg = DIGESTS[oid] ?? (oid === SHA1_OID ? "SHA-1" : fail("unsupported hash in the signing-certificate attribute"));
      hashEl = parts[1];
    }
    if (!(hashEl instanceof asn1js.OctetString)) throw new Error("no certHash");
    const want = await engine.digest({ name: alg }, der(signer));
    if (!equalBytes(want, hashEl.valueBlock.valueHexView)) fail("the signing-certificate attribute names a different certificate");
  } catch (e) {
    if (e instanceof VerifyFail) throw e;
    fail("the signing-certificate attribute is malformed");
  }
}

/**
 * The validated path (leaf first, anchor last), or null. Every link's signature is checked and every
 * certificate must be valid at `at`. No revocation data is given, so pkijs skips revocation.
 */
async function chainTo(
  anchors: pkijs.Certificate[],
  certs: pkijs.Certificate[],
  leaf: pkijs.Certificate,
  at: Date,
  engine: pkijs.ICryptoEngine,
): Promise<pkijs.Certificate[] | null> {
  // pkijs takes the LAST certificate in `certs` as the leaf
  const chain = new pkijs.CertificateChainValidationEngine({
    trustedCerts: anchors,
    certs: [...certs.filter((c) => !sameCert(c, leaf)), leaf],
    checkDate: at,
  });
  const res = await chain.verify({ passedWhenNotRevValues: false }, engine).catch(() => null);
  const path = res?.result ? res.certificatePath : undefined;
  if (!path?.length || !sameCert(path[0], leaf)) return null;
  return path;
}

function checkTimeStampingEku(c: pkijs.Certificate) {
  const ext = c.extensions?.filter((e) => e.extnID === EKU) ?? [];
  const eku = ext[0]?.parsedValue as pkijs.ExtKeyUsage | undefined;
  if (ext.length !== 1 || !ext[0].critical || !eku || eku.keyPurposes.length !== 1 || eku.keyPurposes[0] !== KP_TIME_STAMPING) {
    fail("the signing certificate is not a time-stamping certificate (critical EKU id-kp-timeStamping only)");
  }
}

export async function verifyTimestamp(tsrB64: string, expectedSha256: string, opts: VerifyOptions = {}): Promise<VerifyResult> {
  try {
    if (!/^[0-9a-fA-F]{64}$/.test(expectedSha256)) fail("the expected hash is not a SHA-256 hash");
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(tsrB64.trim());
    } catch {
      return { ok: false, reason: "not a valid timestamp file" };
    }
    if (bytes.byteLength === 0) fail("empty timestamp");

    const { signedData, tstInfo } = parseTimeStampResp(bytes);
    checkImprint(tstInfo, expectedSha256);
    const engine = pkijs.getCrypto(true);

    // 3. one signer, signed attributes bind the TSTInfo
    if (signedData.signerInfos.length !== 1) fail("expected exactly one signer");
    const si = signedData.signerInfos[0];
    if (!si.signedAttrs) fail("the signer has no signed attributes");
    const ct = attr(si, ATTR_CONTENT_TYPE);
    const ctValue = ct?.values[0];
    if (!(ctValue instanceof asn1js.ObjectIdentifier) || ctValue.valueBlock.toString() !== ID_CT_TSTINFO) {
      fail("the signed content type is not a TSTInfo");
    }
    const md = attr(si, ATTR_MESSAGE_DIGEST)?.values[0];
    if (!(md instanceof asn1js.OctetString)) fail("the signer has no message digest");
    const digestName = DIGESTS[si.digestAlgorithm.algorithmId] ?? fail("unsupported digest algorithm (SHA-256/384/512 only)");
    const eContent = signedData.encapContentInfo.eContent!.getValue();
    const actual = await engine.digest({ name: digestName }, eContent);
    if (!equalBytes(actual, (md as asn1js.OctetString).valueBlock.valueHexView)) fail("the signed digest does not match the token content");

    // signer certificate: from the token, else from the bundle
    const bundle = trustOf(opts.trust ?? BUNDLED_TRUST);
    const tokenCerts = (signedData.certificates ?? []).filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate);
    const signer = findSigner(si, [...tokenCerts, ...bundle.flatMap((b) => b.leaves)]);
    if (!signer) fail("the signing certificate is not in the token or the bundle");

    // 4. signature (same call shape as pkijs SignedData.verify)
    const algProblem = signatureAlgorithmProblem(si.signatureAlgorithm);
    if (algProblem) fail(algProblem);
    const sigOk =
      si.signatureAlgorithm.algorithmId === "1.2.840.113549.1.1.1"
        ? await engine.verifyWithPublicKey(si.signedAttrs!.encodedValue, si.signature, signer!.subjectPublicKeyInfo, si.signatureAlgorithm, digestName)
        : await engine.verifyWithPublicKey(si.signedAttrs!.encodedValue, si.signature, signer!.subjectPublicKeyInfo, si.signatureAlgorithm);
    if (!sigOk) fail("the signature does not verify");

    // 5, 6
    await checkSigningCertificate(si, signer!, engine);
    checkTimeStampingEku(signer!);

    // 7. issuer pinning + chain, per authority, from bundled certificates only
    let authority: string | undefined;
    let issuerKnown = false;
    for (const auth of bundle) {
      if (!auth.issuers.some((c) => signer!.issuer.isEqual(c.subject))) continue;
      issuerKnown = true;
      const path = await chainTo(auth.anchors, auth.intermediates, signer!, tstInfo.genTime, engine);
      // the certificate that actually signed the leaf must be a pinned issuer, not just share its name
      if (path && path.length >= 2 && auth.issuers.some((c) => sameCert(c, path[1]))) {
        authority = auth.name;
        break;
      }
    }
    if (!authority) {
      fail(
        issuerKnown
          ? "the signing certificate does not chain to a bundled TSA root through its pinned issuing CA"
          : "the signing certificate was not issued by a bundled issuing CA, so it does not chain to a pinned TSA issuer",
      );
    }

    return { ok: true, tsaTime: tstInfo.genTime, tsa: commonName(signer!) ?? authority!, authority };
  } catch (e) {
    if (e instanceof VerifyFail) return { ok: false, reason: e.message };
    if (e instanceof TsaError) return { ok: false, reason: e.message };
    return { ok: false, reason: "the timestamp could not be checked" };
  }
}
