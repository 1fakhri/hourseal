import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFString, PDFHexString, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { LocalFile } from "@/lib/store/db";
import { sha256Hex } from "@/lib/evidence/hash";
import type { FieldKey, ReviewField } from "@/lib/review/buildFields";
import { renderPlaybook } from "@/lib/playbooks/render";
import { indiaPlaybook } from "@/lib/playbooks/in";
import { indonesiaPlaybook } from "@/lib/playbooks/id";
import type { CaseMeta } from "@/lib/playbooks/types";
import { buildManifest, canonicalJson } from "./manifest";
import { buildPdf, PdfSealError, type PdfDeps, type SealInfo } from "./pdf";

const root = resolve(import.meta.dirname, "../../..");
const fonts = {
  regular: new Uint8Array(readFileSync(resolve(root, "public/fonts/NotoSans-Regular.ttf"))),
  bold: new Uint8Array(readFileSync(resolve(root, "public/fonts/NotoSans-Bold.ttf"))),
};
const PNG = new Uint8Array(readFileSync(resolve(root, "public/demo/in-receipt.png")));
const CASE = "6f1c1d2e-8b0a-4c39-9a51-0d7c3b9e2a11";
const TSR = readFileSync(resolve(root, "src/lib/tsa/__fixtures__/freetsa.tsr")).toString("base64");

let n = 0;
const fld = (key: FieldKey, value: string, extra: Partial<ReviewField> = {}): ReviewField => ({
  id: `${key}:${++n}`, key, label: key, value, source: { kind: "user" }, status: "ok", confirmed: true, ...extra,
});
const inFields = (): ReviewField[] => [
  fld("payment.amount", "50000"),
  fld("payment.time", "2026-11-20T21:41:00+05:30"),
  fld("payment.ref", "418297365012"),
  fld("suspect.upi", "rbi.safecustody@oksbi"),
  fld("suspect.account", "50100123456789"),
  fld("suspect.bank", "HDFC Bank"),
  fld("victim.account", "XXXX1234"),
  fld("victim.bank", "HDFC Bank"),
  fld("scam.type", "Digital arrest", { code: "digital_arrest" }),
  fld("scam.narrative", "A caller said I was under digital arrest 🚨 and told me to pay."),
];
const inMeta: CaseMeta = { country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: "2026-11-20T22:30:00+05:30" };

async function localFile(kind: LocalFile["kind"], name: string, mime: string, bytes: Uint8Array, addedAt: string): Promise<LocalFile> {
  return { id: `f-${name}`, caseId: CASE, kind, name, mime, size: bytes.byteLength, sha256: await sha256Hex(bytes), blob: new Blob([bytes.slice()], { type: mime }), addedAt };
}

// The recorded token is for another manifest, so the token check is stubbed here; the real check
// is exercised in "refuses a seal that is not for this manifest" below.
const calls: Array<[string, string]> = [];
const stubVerify: PdfDeps["verify"] = async (tsr, sha) => {
  calls.push([tsr, sha]);
  return { ok: true, tsaTime: new Date("2026-11-20T17:05:02.000Z"), tsa: "www.freetsa.org" };
};

async function make(country: "in" | "id" = "in", deps: PdfDeps = { verify: stubVerify }) {
  const fields = inFields();
  const meta = country === "in" ? inMeta : { ...inMeta, country: "id" as const, tz: "Asia/Jakarta" };
  const rendered = renderPlaybook(country === "in" ? indiaPlaybook : indonesiaPlaybook, fields, meta);
  const files = [
    await localFile("chat_export", "WhatsApp Chat with Rohan Verma.txt", "text/plain", new TextEncoder().encode("chat"), "2026-11-20T17:00:00.000Z"),
    await localFile("receipt", "GPay 418297365012.png", "image/png", PNG, "2026-11-20T17:01:00.000Z"),
  ];
  const { manifest, sha256, fieldsSalt } = await buildManifest({ caseId: CASE, version: 1, prevPackId: null, files, fields, playbookId: country, sealedAtClient: "2026-11-20T17:05:00.000Z" });
  const seal: SealInfo = { slug: "AbCdEfGhIjKlMnOpQrStUv", tsa: "www.freetsa.org", tsaTime: "2026-11-20T17:05:02.000Z", version: 1, verifyUrl: "https://hourseal.example/verify/AbCdEfGhIjKlMnOpQrStUv", tsr: TSR };
  const blob = await buildPdf({ caseMeta: meta, rendered, files, manifest, seal, fields, fieldsSalt, fonts }, deps);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, manifest, sha256, files, blob, fields, fieldsSalt };
}

async function pagesText(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/\s+/g, " "));
  }
  return out;
}

/** Page n's colours as pdf.js reads them from the operator list: every fill and stroke RGB, as "#rrggbb". */
async function pageColours(bytes: Uint8Array, n = 1): Promise<{ fill: string[]; stroke: string[] }> {
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const ops = await (await doc.getPage(n)).getOperatorList();
  const fill: string[] = [];
  const stroke: string[] = [];
  ops.fnArray.forEach((fn, i) => {
    if (fn === OPS.setFillRGBColor) fill.push(String(ops.argsArray[i][0]).toLowerCase());
    if (fn === OPS.setStrokeRGBColor) stroke.push(String(ops.argsArray[i][0]).toLowerCase());
  });
  return { fill, stroke };
}

describe("buildPdf", () => {
  // Review Focus 5 (V3 Task 7): page 1's stamp is the case seal pressed from the pack hash, in petrol, its marks and
  // hourglass white; the v2 rosette's teal and its tint are gone (the petrol ruling: no green in HourSeal's own output)
  it("page 1's stamp is the hash seal in petrol, white marks and hourglass, none of the old teal", async () => {
    const { bytes } = await make();
    const { fill, stroke } = await pageColours(bytes);
    expect(fill).toContain("#0c5563");
    expect(fill).toContain("#ffffff");
    expect(stroke).toContain("#ffffff");
    for (const old of ["#0f5c5a", "#8fb3aa"]) {
      expect(fill).not.toContain(old);
      expect(stroke).not.toContain(old);
    }
  });

  it("buildPdf output contains the sealed hash and the ₹ amount", async () => {
    const { bytes, sha256, blob } = await make();
    expect(blob.type).toBe("application/pdf");
    const pages = await pagesText(bytes);
    const all = pages.join("\n");
    expect(pages[0]).toContain(sha256);
    expect(all).toContain("₹50,000");
  });

  it("page 1 is a plain summary: case, sealed time and TSA, verify URL, what it proves and what it doesn't", async () => {
    const { bytes } = await make();
    const p1 = (await pagesText(bytes))[0];
    expect(p1).toContain(CASE);
    expect(p1).toContain("www.freetsa.org");
    expect(p1).toContain("20 Nov 2026");
    // the zone as the app names it, and no middle-dot meta strings (R3 review, M7)
    expect(p1).toContain("IST (2026-11-20");
    expect(p1).not.toContain("GMT+5:30");
    expect(p1).not.toContain(" · ");
    expect(p1).toContain("https://hourseal.example/verify/AbCdEfGhIjKlMnOpQrStUv");
    expect(p1).toMatch(/What this proves/);
    expect(p1).toMatch(/What it doesn.t prove/);
    expect(p1).toMatch(/byte for byte/i);
    expect(p1).toMatch(/genuine|who wrote/i);
  });

  it("fills the sealed-pack placeholders in letters and prints the report", async () => {
    const { bytes } = await make();
    const all = (await pagesText(bytes)).join("\n");
    expect(all).not.toContain("{{");
    expect(all).not.toContain("??"); // line breaks are kept, not replaced
    expect(all).toContain("Sir / Madam,");
    expect(all).toContain("1930");
    expect(all).toContain("418297365012");
    expect(all).toContain("rbi.safecustody@oksbi");
  });

  it("embeds each image with its SHA-256 printed under it, then a manifest appendix", async () => {
    const { bytes, files, manifest } = await make();
    const pages = await pagesText(bytes);
    const receipt = files[1];
    const imgPage = pages.findIndex((p) => p.includes("receipt-1.png") && p.includes(receipt.sha256));
    expect(imgPage).toBeGreaterThan(0);
    const appendix = pages.findIndex((p) => /Appendix/.test(p) && p.includes(manifest.fieldsSha256));
    expect(appendix).toBeGreaterThan(imgPage);
    for (const f of manifest.files) expect(pages[appendix] + (pages[appendix + 1] ?? "")).toContain(f.sha256);
    // the chat export's raw name (a contact name) is not printed anywhere
    expect(pages.join("\n")).not.toContain("Rohan Verma");
    const doc = await PDFDocument.load(bytes);
    const images = doc.getPages().flatMap((p) => {
      const xo = p.node.Resources()?.lookup(PDFName.of("XObject"));
      return xo instanceof PDFDict ? xo.keys() : [];
    });
    expect(images.length).toBe(1);
  });

  it("attaches manifest.json (the exact sealed bytes), timestamp.tsr and fields.json (salt + fields)", async () => {
    const { bytes, manifest, fields, fieldsSalt } = await make();
    const att = await attachments(bytes);
    expect(new TextDecoder().decode(att["manifest.json"])).toBe(canonicalJson(manifest));
    expect(Buffer.from(att["timestamp.tsr"]).toString("base64")).toBe(TSR);
    const doc = JSON.parse(new TextDecoder().decode(att["fields.json"]));
    expect(doc.salt).toBe(fieldsSalt);
    expect(doc.fields.length).toBe(fields.filter((f) => f.confirmed).length);
    expect(await sha256Hex(att["fields.json"])).toBe(manifest.fieldsSha256);
    // verification from the PDF alone: its salt + its fields recompute the sealed fieldsSha256
    expect(await sha256Hex(new TextEncoder().encode(canonicalJson({ salt: doc.salt, fields: doc.fields })))).toBe(manifest.fieldsSha256);
    // the salt is printed in the appendix too
    const pages = await pagesText(bytes);
    expect(pages.at(-1)! + pages.at(-2)!).toContain(fieldsSalt);
  });

  it("checks the token against the manifest hash before printing", async () => {
    calls.length = 0;
    const { sha256 } = await make();
    expect(calls).toEqual([[TSR, sha256]]);
  });

  it("refuses a seal that is not for this manifest", async () => {
    // the real verifier: the recorded FreeTSA token is for a different manifest
    await expect(make("in", {})).rejects.toBeInstanceOf(PdfSealError);
  });

  it("refuses a file that is not in the manifest, and mismatched seal details", async () => {
    const fields = inFields();
    const rendered = renderPlaybook(indiaPlaybook, fields, inMeta);
    const files = [await localFile("receipt", "a.png", "image/png", PNG, "2026-11-20T17:01:00.000Z")];
    const { manifest } = await buildManifest({ caseId: CASE, version: 1, prevPackId: null, files, fields, playbookId: "in", sealedAtClient: "2026-11-20T17:05:00.000Z" });
    const seal: SealInfo = { slug: "AbCdEfGhIjKlMnOpQrStUv", tsa: "www.freetsa.org", tsaTime: "2026-11-20T17:05:02.000Z", version: 1, verifyUrl: "https://x.example/verify/AbCdEfGhIjKlMnOpQrStUv", tsr: TSR };
    const extra = await localFile("screenshot", "b.png", "image/png", new Uint8Array([...PNG, 0]), "2026-11-20T17:02:00.000Z");
    const deps = { verify: stubVerify };
    await expect(buildPdf({ caseMeta: inMeta, rendered, files: [...files, extra], manifest, seal, fonts }, deps)).rejects.toBeInstanceOf(PdfSealError);
    await expect(buildPdf({ caseMeta: inMeta, rendered, files, manifest, seal: { ...seal, tsaTime: "2026-11-20T17:06:00.000Z" }, fonts }, deps)).rejects.toBeInstanceOf(PdfSealError);
    await expect(buildPdf({ caseMeta: inMeta, rendered, files, manifest, seal: { ...seal, version: 2 }, fonts }, deps)).rejects.toBeInstanceOf(PdfSealError);
    await expect(buildPdf({ caseMeta: inMeta, rendered, files, manifest, seal, fonts }, deps)).resolves.toBeInstanceOf(Blob);
  });

  it("works for Indonesia (Rp)", async () => {
    const { bytes } = await make("id");
    const all = (await pagesText(bytes)).join("\n");
    expect(all).toContain("Rp");
    expect(all).toContain("WIB (2026-"); // Jakarta's zone as the app names it
  });
});

async function attachments(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  const doc = await PDFDocument.load(bytes);
  const names = doc.catalog.lookup(PDFName.of("Names"), PDFDict);
  const ef = names.lookup(PDFName.of("EmbeddedFiles"), PDFDict);
  const arr = ef.lookup(PDFName.of("Names"), PDFArray);
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < arr.size(); i += 2) {
    const name = (arr.lookup(i) as PDFString | PDFHexString).decodeText();
    const spec = arr.lookup(i + 1, PDFDict);
    const stream = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F")) as PDFRawStream;
    out[name] = decodePDFRawStream(stream).decode();
  }
  return out;
}
