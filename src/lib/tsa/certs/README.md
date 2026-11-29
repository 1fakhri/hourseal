# Bundled TSA certificates

`verifyTimestamp` (src/lib/tsa/verify.ts) checks a token's signature, then **pins the issuer**: the
signer's certificate must have been issued directly by one of the authority's bundled **issuing CAs**,
and its path is built **only from the bundled certificates** below (never from certificates carried in
the token, never from a system or browser store) up to that authority's bundled **root**.

- FreeTSA: the signer must be issued by the FreeTSA Root CA itself (that is how FreeTSA issues its TSA
  certificate). The bundled `freetsa-tsa.crt` is only used to find the signer if a token lacks it.
- DigiCert: the signer must be issued by "DigiCert Trusted G4 TimeStamping RSA4096 SHA256 2025 CA1".
  DigiCert Trusted Root G4 also sits above many other CAs; a time-stamping certificate from any other
  CA under that root is refused, so a holder of such a certificate cannot mint tokens that pass here.
  When DigiCert moves its responders to a new issuing CA, that CA must be added here (and older ones
  kept so older tokens still verify).

`src/lib/tsa/certs.ts` holds the same PEM text as string constants (so the check runs in the browser and on
Vercel without file access). `certs.test.ts` fails if a string and its file differ.

Fetched 2026-11-29. "File SHA-256" is of the file as committed (PEM, LF line endings; `.gitattributes`
keeps them LF). "Cert SHA-256" is the fingerprint of the DER certificate (`openssl x509 -noout -fingerprint -sha256`),
which does not depend on line endings.

| File | Role | Source URL | Subject CN | Valid until | File SHA-256 | Cert SHA-256 |
|---|---|---|---|---|---|---|
| `freetsa-root.crt` | **anchor** and **pinned issuer** | https://freetsa.org/files/cacert.pem | www.freetsa.org (OU=Root CA) | 2041-03-07 | `2151b61137ffa86bf664691ba67e7da0b19f98c758e3d228d5d8ebf27e044438` | `A6:37:9E:7C:EC:C0:5F:AA:3C:BF:07:60:13:D7:45:E3:27:BB:BA:A3:8C:0B:9A:F2:24:69:D4:70:1D:18:AA:BC` |
| `freetsa-tsa.crt` | known TSA signer (EC key, EKU timeStamping, critical); lookup only | https://freetsa.org/files/tsa.crt | www.freetsa.org (OU=TSA) | 2040-02-02 | `8bfb0305bb64e2571ca507552ef3245cb1c2fee8728e0ff8689225081ea13467` | `32:E8:41:A9:5C:C1:16:41:01:FF:DE:41:29:8E:F2:FC:75:C1:C4:37:2E:F0:95:E8:8A:6B:BD:47:DF:B1:91:FC` |
| `digicert-trusted-root-g4.crt` | **anchor** | https://cacerts.digicert.com/DigiCertTrustedRootG4.crt (DER, converted to PEM) | DigiCert Trusted Root G4 | 2038-01-15 | `ce7d6b44f5d510391be98c8d76b18709400a30cd87659bfebe1c6f97ff5181ee` | `55:2F:7B:DC:F1:A7:AF:9E:6C:E6:72:01:7F:4F:12:AB:F7:72:40:C7:8E:76:1A:C2:03:D1:D9:D2:0A:C8:99:88` |
| `digicert-g4-timestamping-2025-ca1.crt` | **pinned issuer** (issues DigiCert's timestamp responders); the only intermediate used for path building | http://cacerts.digicert.com/DigiCertTrustedG4TimeStampingRSA4096SHA2562025CA1.crt (DER, converted to PEM; the URL in the responder certificate's AIA) | DigiCert Trusted G4 TimeStamping RSA4096 SHA256 2025 CA1 | 2038-01-14 | `5e13de210e735b614d6ec948361aadef9dd6c0ef575382a75f57fd59e183b90e` | `CA:0B:15:54:EC:D9:01:EA:19:DC:AD:87:49:E9:F2:64:8C:8D:6D:FC:EA:1A:DD:9D:2C:21:09:41:5B:B8:2C:CD` |

Cross-checked the same day: both recorded fixture tokens in `../__fixtures__/` verify with OpenSSL against these
files (`openssl ts -verify -in freetsa.tsr -data sealed-input.json -CAfile freetsa-root.crt -untrusted freetsa-tsa.crt`,
and the DigiCert equivalent), independently of our code.

Not checked by `verifyTimestamp`: revocation (no CRL or OCSP lookups; the check is offline and runs in
the browser). A TSA key compromise announced later would not be detected here.

When a TSA rotates its signer certificate under the same issuing CA, nothing needs to change. When the
issuing CA or the root changes, add the new one here (keep the old ones so old tokens still verify), add it
to `BUNDLED_TRUST` in certs.ts, and record its source and hashes.
