// TEST-ONLY: builds certificates and RFC 3161 replies with throwaway WebCrypto keys, so the
// verifier's refusal paths (forgeries, wrong issuers, missing attributes) can be exercised.
// Never imported by application code.
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { bytesToBase64, hexToBytes, toArrayBuffer } from "../bytes";
import { ID_CT_TSTINFO, ID_SIGNED_DATA, SHA256_OID } from "../request";

export const KP_TIME_STAMPING = "1.3.6.1.5.5.7.3.8";
const KP_CODE_SIGNING = "1.3.6.1.5.5.7.3.3";
export { KP_CODE_SIGNING };

export type Issued = { cert: pkijs.Certificate; key: CryptoKey };

export async function keyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
}

export function rdn(cn: string): pkijs.RelativeDistinguishedNames {
  return new pkijs.RelativeDistinguishedNames({
    typesAndValues: [new pkijs.AttributeTypeAndValue({ type: "2.5.4.3", value: new asn1js.Utf8String({ value: cn }) })],
  });
}

let serial = 1000;

export type CertOptions = {
  subject: pkijs.RelativeDistinguishedNames;
  issuer?: Issued; // omitted: self-signed with `keys`
  issuerName?: pkijs.RelativeDistinguishedNames; // override the issuer name (forgeries)
  serialNumber?: asn1js.Integer;
  keys?: CryptoKeyPair;
  ca?: boolean;
  eku?: { purposes: string[]; critical: boolean } | null; // default for leaves: critical timeStamping
  notBefore?: Date;
  notAfter?: Date;
};

export async function makeCert(o: CertOptions): Promise<Issued> {
  const keys = o.keys ?? (await keyPair());
  const cert = new pkijs.Certificate();
  cert.version = 2;
  cert.serialNumber = o.serialNumber ?? new asn1js.Integer({ value: serial++ });
  cert.subject = o.subject;
  cert.issuer = o.issuerName ?? (o.issuer ? o.issuer.cert.subject : o.subject);
  cert.notBefore.value = o.notBefore ?? new Date("2026-01-01T00:00:00Z");
  cert.notAfter.value = o.notAfter ?? new Date("2030-01-01T00:00:00Z");
  const ext: pkijs.Extension[] = [];
  const bc = new pkijs.BasicConstraints({ cA: !!o.ca });
  ext.push(new pkijs.Extension({ extnID: "2.5.29.19", critical: true, extnValue: bc.toSchema().toBER(false), parsedValue: bc }));
  // keyCertSign + cRLSign for CAs, digitalSignature for leaves
  const ku = new asn1js.BitString({ valueHex: new Uint8Array([o.ca ? 0x06 : 0x80]).buffer, unusedBits: o.ca ? 1 : 7 });
  ext.push(new pkijs.Extension({ extnID: "2.5.29.15", critical: true, extnValue: ku.toBER(false), parsedValue: ku }));
  const eku = o.eku === undefined ? (o.ca ? null : { purposes: [KP_TIME_STAMPING], critical: true }) : o.eku;
  if (eku) {
    const e = new pkijs.ExtKeyUsage({ keyPurposes: eku.purposes });
    ext.push(new pkijs.Extension({ extnID: "2.5.29.37", critical: eku.critical, extnValue: e.toSchema().toBER(false), parsedValue: e }));
  }
  cert.extensions = ext;
  await cert.subjectPublicKeyInfo.importKey(keys.publicKey);
  await cert.sign(o.issuer ? o.issuer.key : keys.privateKey, "SHA-256");
  // round-trip so every field carries its encoded form, as a parsed certificate would
  return { cert: pkijs.Certificate.fromBER(cert.toSchema(true).toBER()), key: keys.privateKey };
}

export const toPem = (c: pkijs.Certificate) =>
  `-----BEGIN CERTIFICATE-----\n${bytesToBase64(new Uint8Array(c.toSchema().toBER())).replace(/(.{64})/g, "$1\n")}\n-----END CERTIFICATE-----`;

export function makeTstInfo(o: { sha256Hex: string; genTime: Date; nonce?: Uint8Array; hashOid?: string }): ArrayBuffer {
  const tst = new pkijs.TSTInfo({
    version: 1,
    policy: "1.3.6.1.4.1.99999.1",
    messageImprint: new pkijs.MessageImprint({
      hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: o.hashOid ?? SHA256_OID, algorithmParams: new asn1js.Null() }),
      hashedMessage: new asn1js.OctetString({ valueHex: toArrayBuffer(hexToBytes(o.sha256Hex)) }),
    }),
    serialNumber: new asn1js.Integer({ value: serial++ }),
    genTime: o.genTime,
    ...(o.nonce ? { nonce: new asn1js.Integer({ valueHex: toArrayBuffer(o.nonce) }) } : {}),
  });
  return tst.toSchema().toBER();
}

export type TokenOptions = {
  tstInfo: ArrayBuffer;
  signer: Issued;
  certs: pkijs.Certificate[];
  ess?: "v1" | "v2" | "none";
  essCert?: pkijs.Certificate; // the certificate the ESS attribute names (default: signer)
};

/** A granted TimeStampResp, signed (ECDSA SHA-256) over freshly built signed attributes. */
export async function makeToken(o: TokenOptions): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", o.tstInfo);
  const attrs = [
    new pkijs.Attribute({ type: "1.2.840.113549.1.9.3", values: [new asn1js.ObjectIdentifier({ value: ID_CT_TSTINFO })] }),
    new pkijs.Attribute({ type: "1.2.840.113549.1.9.4", values: [new asn1js.OctetString({ valueHex: digest })] }),
  ];
  const ess = o.ess ?? "v2";
  if (ess !== "none") {
    const named = new Uint8Array((o.essCert ?? o.signer.cert).toSchema().toBER());
    const certHash = await crypto.subtle.digest(ess === "v2" ? "SHA-256" : "SHA-1", named);
    const id = new asn1js.Sequence({ value: [new asn1js.OctetString({ valueHex: certHash })] });
    attrs.push(
      new pkijs.Attribute({
        type: ess === "v2" ? "1.2.840.113549.1.9.16.2.47" : "1.2.840.113549.1.9.16.2.12",
        values: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [id] })] })],
      }),
    );
  }
  const sd = new pkijs.SignedData({
    version: 3,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: ID_CT_TSTINFO, eContent: new asn1js.OctetString({ valueHex: o.tstInfo }) }),
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: o.signer.cert.issuer, serialNumber: o.signer.cert.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes: attrs }),
      }),
    ],
    certificates: o.certs,
  });
  await sd.sign(o.signer.key, 0, "SHA-256");
  const resp = new pkijs.TimeStampResp({
    status: new pkijs.PKIStatusInfo({ status: 0 }),
    timeStampToken: new pkijs.ContentInfo({ contentType: ID_SIGNED_DATA, content: sd.toSchema(true) }),
  });
  return new Uint8Array(resp.toSchema().toBER());
}

/** A test PKI: root -> issuing CA -> TSA leaf, plus a second CA under the same root. */
export async function testPki() {
  const root = await makeCert({ subject: rdn("Test Root"), ca: true });
  const ca1 = await makeCert({ subject: rdn("Test TSA CA 1"), issuer: root, ca: true });
  const ca2 = await makeCert({ subject: rdn("Test Other CA 2"), issuer: root, ca: true });
  const leaf1 = await makeCert({ subject: rdn("Test TSA 1"), issuer: ca1 });
  const leaf2 = await makeCert({ subject: rdn("Test TSA via CA 2"), issuer: ca2 });
  return { root, ca1, ca2, leaf1, leaf2 };
}
