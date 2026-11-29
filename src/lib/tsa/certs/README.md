# Bundled TSA certificates

`verifyTimestamp` (src/lib/tsa/verify.ts) checks a token's signature, then builds the signer's
certificate chain up to one of the two **trust anchors** below. It never uses a certificate from the
system or browser store, and never fetches one. The two non-root certificates are bundled only so a
path can be built if a token is missing them; trusting them adds nothing beyond the roots.

`src/lib/tsa/certs.ts` holds the same PEM text as string constants (so the check runs in the browser and on
Vercel without file access). `certs.test.ts` fails if a string and its file differ.

Fetched 2026-11-29. "File SHA-256" is of the file as committed (PEM, LF line endings; `.gitattributes`
keeps them LF). "Cert SHA-256" is the fingerprint of the DER certificate (`openssl x509 -noout -fingerprint -sha256`),
which does not depend on line endings.

| File | Role | Source URL | Subject CN | Valid until | File SHA-256 | Cert SHA-256 |
|---|---|---|---|---|---|---|
| `freetsa-root.crt` | **anchor** | https://freetsa.org/files/cacert.pem | www.freetsa.org (OU=Root CA) | 2041-03-07 | `2151b61137ffa86bf664691ba67e7da0b19f98c758e3d228d5d8ebf27e044438` | `A6:37:9E:7C:EC:C0:5F:AA:3C:BF:07:60:13:D7:45:E3:27:BB:BA:A3:8C:0B:9A:F2:24:69:D4:70:1D:18:AA:BC` |
| `freetsa-tsa.crt` | TSA signer (EC key, EKU timeStamping, critical) | https://freetsa.org/files/tsa.crt | www.freetsa.org (OU=TSA) | 2040-02-02 | `8bfb0305bb64e2571ca507552ef3245cb1c2fee8728e0ff8689225081ea13467` | `32:E8:41:A9:5C:C1:16:41:01:FF:DE:41:29:8E:F2:FC:75:C1:C4:37:2E:F0:95:E8:8A:6B:BD:47:DF:B1:91:FC` |
| `digicert-trusted-root-g4.crt` | **anchor** | https://cacerts.digicert.com/DigiCertTrustedRootG4.crt (DER, converted to PEM) | DigiCert Trusted Root G4 | 2038-01-15 | `ce7d6b44f5d510391be98c8d76b18709400a30cd87659bfebe1c6f97ff5181ee` | `55:2F:7B:DC:F1:A7:AF:9E:6C:E6:72:01:7F:4F:12:AB:F7:72:40:C7:8E:76:1A:C2:03:D1:D9:D2:0A:C8:99:88` |
| `digicert-g4-timestamping-2025-ca1.crt` | intermediate (issues DigiCert's timestamp responders) | http://cacerts.digicert.com/DigiCertTrustedG4TimeStampingRSA4096SHA2562025CA1.crt (DER, converted to PEM; the URL in the responder certificate's AIA) | DigiCert Trusted G4 TimeStamping RSA4096 SHA256 2025 CA1 | 2038-01-14 | `5e13de210e735b614d6ec948361aadef9dd6c0ef575382a75f57fd59e183b90e` | `CA:0B:15:54:EC:D9:01:EA:19:DC:AD:87:49:E9:F2:64:8C:8D:6D:FC:EA:1A:DD:9D:2C:21:09:41:5B:B8:2C:CD` |

Cross-checked the same day: both recorded fixture tokens in `../__fixtures__/` verify with OpenSSL against these
files (`openssl ts -verify -in freetsa.tsr -data sealed-input.json -CAfile freetsa-root.crt -untrusted freetsa-tsa.crt`,
and the DigiCert equivalent), independently of our code.

Not checked by `verifyTimestamp`: revocation (no CRL or OCSP lookups; the check is offline and runs in
the browser). A TSA key compromise announced later would not be detected here.

When a TSA rotates its signer certificate under the same root, nothing needs to change. When a root
changes, add the new root here (keep the old one so old tokens still verify) and record its source and hashes.
