// Offline verification of an RFC 3161 time-stamp token against the bundled TSA certificates.
// Runs in the browser (the verify page) and in Node: WebCrypto through pkijs's engine, no Node APIs.
//
// ok: true means all of the following hold:
//  1. the reply is a granted TimeStampResp holding a SignedData whose content is a TSTInfo;
//  2. the TSTInfo's messageImprint uses SHA-256 and equals `expectedSha256`;
//  3. there is exactly one signer; its signed attributes carry content-type = id-ct-TSTInfo and a
//     message-digest equal to the digest of the TSTInfo bytes (SHA-256/384/512 only);
//  4. the signature over the signed attributes verifies with the signer certificate's public key
//     (RSA, RSA-PSS or ECDSA with SHA-2);
//  5. the signing-certificate attribute (ESS, v1 or v2) names that same certificate by hash;
//  6. the signer certificate has extended key usage id-kp-timeStamping only, marked critical;
//  7. the signer certificate chains, with every signature checked and every certificate valid at
//     the token's time (genTime), to one of the BUNDLED roots (never a system or browser store).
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
// Signature algorithms accepted for the token signature (no SHA-1 based ones).
const SIGNATURE_ALGS = new Set([
  "1.2.840.113549.1.1.1", // rsaEncryption (hash from the signer's digest algorithm, SHA-2 only)
  "1.2.840.113549.1.1.10", // RSASSA-PSS
  "1.2.840.113549.1.1.11", // sha256WithRSAEncryption
  "1.2.840.113549.1.1.12", // sha384WithRSAEncryption
  "1.2.840.113549.1.1.13", // sha512WithRSAEncryption
  "1.2.840.10045.4.3.2", // ecdsa-with-SHA256
  "1.2.840.10045.4.3.3", // ecdsa-with-SHA384
  "1.2.840.10045.4.3.4", // ecdsa-with-SHA512
]);

class VerifyFail extends Error {}
const fail = (reason: string): never => {
  throw new VerifyFail(reason);
};

function pemToCert(pem: string): pkijs.Certificate {
  const b64 = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  return pkijs.Certificate.fromBER(toArrayBuffer(base64ToBytes(b64)));
}

const parsed = new WeakMap<TsaTrust[], { name: string; anchors: pkijs.Certificate[]; intermediates: pkijs.Certificate[] }[]>();
function trustOf(trust: TsaTrust[]) {
  let p = parsed.get(trust);
  if (!p) {
    p = trust.map((t) => ({ name: t.name, anchors: t.anchors.map(pemToCert), intermediates: t.intermediates.map(pemToCert) }));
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

const spki = (c: pkijs.Certificate) => new Uint8Array(c.subjectPublicKeyInfo.toSchema().toBER());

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
    const bundled = bundle.flatMap((b) => [...b.intermediates, ...b.anchors]);
    const signer = findSigner(si, [...tokenCerts, ...bundled]);
    if (!signer) fail("the signing certificate is not in the token or the bundle");

    // 4. signature (same call shape as pkijs SignedData.verify)
    if (!SIGNATURE_ALGS.has(si.signatureAlgorithm.algorithmId)) fail("unsupported signature algorithm");
    const sigOk =
      si.signatureAlgorithm.algorithmId === "1.2.840.113549.1.1.1"
        ? await engine.verifyWithPublicKey(si.signedAttrs!.encodedValue, si.signature, signer!.subjectPublicKeyInfo, si.signatureAlgorithm, digestName)
        : await engine.verifyWithPublicKey(si.signedAttrs!.encodedValue, si.signature, signer!.subjectPublicKeyInfo, si.signatureAlgorithm);
    if (!sigOk) fail("the signature does not verify");

    // 5, 6
    await checkSigningCertificate(si, signer!, engine);
    checkTimeStampingEku(signer!);

    // 7. chain to a bundled root, valid at genTime.
    const anchors = bundle.flatMap((b) => b.anchors);
    const anchorKeys = anchors.map(spki);
    // A token may carry a cross-certificate for a root we already trust (DigiCert ships "Trusted
    // Root G4" signed by "Assured ID Root CA"). pkijs's path builder gives up on the first branch
    // that dead-ends, so certificates for an anchor's own key are dropped: the anchor stands in.
    const notAnchorKey = (c: pkijs.Certificate) => !anchorKeys.some((k) => equalBytes(k, spki(c)));
    const intermediates = bundle.flatMap((b) => b.intermediates);
    const res =
      (await chainTo(anchors, [...tokenCerts, ...intermediates].filter(notAnchorKey), signer!, tstInfo.genTime, engine)) ??
      // other dead-end extras in the token: retry with the bundled intermediates only
      (await chainTo(anchors, intermediates.filter(notAnchorKey), signer!, tstInfo.genTime, engine));
    if (!res) fail("the signing certificate does not chain to a bundled TSA root");
    const root = res!.at(-1)!;
    const authority = bundle.find((b) => b.anchors.some((a) => sameCert(a, root)))?.name;
    if (!authority) fail("the signing certificate does not chain to a bundled TSA root");

    return { ok: true, tsaTime: tstInfo.genTime, tsa: commonName(signer!) ?? authority, authority };
  } catch (e) {
    if (e instanceof VerifyFail) return { ok: false, reason: e.message };
    if (e instanceof TsaError) return { ok: false, reason: e.message };
    return { ok: false, reason: "the timestamp could not be checked" };
  }
}
