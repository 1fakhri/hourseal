// The evidence-pack PDF, built on the device (pdf-lib). Page 1 is a plain summary for police and
// the bank (what was sealed, when, by whom, how to check, and what that does and does not prove);
// then the report (call card, form answers, letters, deadlines); then each image with the SHA-256
// of its ORIGINAL file under it; then the sealed manifest. Every page footer carries the manifest
// hash. The PDF also carries manifest.json (the exact sealed bytes), timestamp.tsr (the TSA token)
// and, when given, fields.json (the confirmed details whose hash is fieldsSha256) as attachments,
// so anyone can re-check the seal with standard tools (OpenSSL) and no HourSeal code.
// Text uses Noto Sans (embedded, subset; it has ₹ which the standard PDF fonts cannot encode);
// hashes use Courier.
import fontkit from "@pdf-lib/fontkit";
import { LineCapStyle, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { LocalFile } from "@/lib/store/db";
import type { ReviewField } from "@/lib/review/buildFields";
import type { CaseMeta, RenderedPlaybook } from "@/lib/playbooks/types";
import { base64ToBytes } from "@/lib/tsa/bytes";
import { verifyTimestamp } from "@/lib/tsa/verify";
import { fillSeal } from "@/lib/playbooks/render";
import { humanSize, zoneAbbr } from "@/lib/case/format";
import { sealShape } from "@/lib/seal/shape";
import { canonicalBytes, fieldsDigest, manifestSha256, type Manifest } from "./manifest";

export type SealInfo = {
  slug: string;
  tsa: string; // the TSA signer's name (certificate CN)
  tsaTime: string; // ISO, from the signed token
  version: number;
  verifyUrl: string;
  tsr: string; // base64 TimeStampResp
};

export type PdfFonts = { regular: Uint8Array; bold: Uint8Array };

export type PdfInput = {
  caseMeta: CaseMeta;
  rendered: RenderedPlaybook;
  files: LocalFile[];
  manifest: Manifest;
  seal: SealInfo;
  fields?: ReviewField[]; // with fieldsSalt: attached as fields.json ({salt, fields}) and the salt printed
  fieldsSalt?: string; // from buildManifest; kept on the device, never sent to the server
  fonts?: PdfFonts; // default: fetched from /fonts (browser)
};

export class PdfSealError extends Error {}

export type PdfDeps = { verify?: typeof verifyTimestamp };

const A4: [number, number] = [595.28, 841.89];
const M = 48; // margin
const FOOT = 36;
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.36, 0.36, 0.4);
const LINE = rgb(0.78, 0.78, 0.8);
// the stamp: the case seal that holds, pressed in petrol (#0c5563, the petrol ruling: never green), its marks white
const PETROL = rgb(12 / 255, 85 / 255, 99 / 255);
const WHITE = rgb(1, 1, 1);

async function defaultFonts(): Promise<PdfFonts> {
  const get = async (p: string) => new Uint8Array(await (await fetch(p)).arrayBuffer());
  const [regular, bold] = await Promise.all([get("/fonts/NotoSans-Regular.ttf"), get("/fonts/NotoSans-Bold.ttf")]);
  return { regular, bold };
}

function fmtTime(iso: string, tz: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(d);
  // the zone as the app names it (IST, WIB), never "GMT+5:30" (R3 review, M7)
  return `${local} ${zoneAbbr(iso, tz)} (${d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC")})`;
}


// zero-width and bidi control characters: dropped from printed text
const invisible = (cp: number) =>
  (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff;

/** Lays text out top to bottom, adding pages as needed. */
class Writer {
  page!: PDFPage;
  y = 0;
  readonly width = A4[0] - 2 * M;
  /** room kept clear at the right of the text (page 1's top lines, beside the seal stamp) */
  pad = 0;
  private supported: Set<number>;

  constructor(
    private doc: PDFDocument,
    readonly sans: PDFFont,
    readonly bold: PDFFont,
    readonly mono: PDFFont,
  ) {
    this.supported = new Set(sans.getCharacterSet());
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - M;
  }

  ensure(h: number) {
    if (this.y - h < M + FOOT) this.newPage();
  }

  /** Characters the embedded font lacks (emoji, other scripts) become "?" instead of failing. */
  clean(s: string, font: PDFFont): string {
    let r = "";
    for (const ch of s) {
      const cp = ch.codePointAt(0)!;
      if (cp === 9) r += "  ";
      else if (cp === 10 || cp === 13) r += ch;
      else if (invisible(cp)) continue;
      else if (font === this.mono) r += cp >= 0x20 && cp <= 0x7e ? ch : "?";
      else r += this.supported.has(cp) ? ch : "?";
    }
    return r;
  }

  wrap(text: string, font: PDFFont, size: number, width = this.width): string[] {
    const lines: string[] = [];
    for (const para of this.clean(text, font).split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        if (word === "") continue;
        const tryLine = line + word;
        if (font.widthOfTextAtSize(tryLine, size) <= width) {
          line = tryLine;
          continue;
        }
        if (line.trim() !== "") lines.push(line.trimEnd());
        line = "";
        let rest = word.trimStart();
        // a word wider than the line (a hash, a URL) is broken by characters
        while (rest && font.widthOfTextAtSize(rest, size) > width) {
          let n = rest.length;
          while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > width) n--;
          lines.push(rest.slice(0, n));
          rest = rest.slice(n);
        }
        line = rest;
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  text(t: string, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) {
    const font = o.font ?? this.sans;
    const size = o.size ?? 10.5;
    const lh = size * 1.4;
    const indent = o.indent ?? 0;
    for (const l of this.wrap(t, font, size, this.width - indent - this.pad)) {
      this.ensure(lh);
      this.y -= lh;
      if (l) this.page.drawText(l, { x: M + indent, y: this.y + size * 0.3, size, font, color: o.color ?? INK });
    }
    this.y -= o.gap ?? 4;
  }

  heading(t: string, size = 14) {
    this.ensure(size * 3);
    this.y -= size * 0.6;
    this.text(t, { font: this.bold, size, gap: 6 });
  }

  label(t: string) {
    this.text(t, { size: 8.5, color: MUTED, gap: 0 });
  }

  rule() {
    this.ensure(10);
    this.y -= 6;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4[0] - M, y: this.y }, thickness: 0.6, color: LINE });
    this.y -= 8;
  }

  /** A titled block of points under a rule (kept on one page): a rule, not a grey box (R3 review, M7). */
  box(title: string, items: string[], size = 9.5) {
    const pad = 10;
    const inner = this.width - 10;
    const lh = size * 1.4;
    const lines = items.map((i) => this.wrap(i, this.sans, size, inner));
    const h = pad + 18 + lines.reduce((n, l) => n + l.length * lh + 4, 0);
    this.ensure(h);
    const top = this.y;
    this.page.drawLine({ start: { x: M, y: top }, end: { x: A4[0] - M, y: top }, thickness: 0.6, color: LINE });
    let y = top - pad - 12;
    this.page.drawText(this.clean(title, this.bold), { x: M, y, size: 11, font: this.bold, color: INK });
    y -= 8;
    for (const block of lines) {
      block.forEach((l, i) => {
        y -= lh;
        if (i === 0) this.page.drawText("•", { x: M, y: y + size * 0.3, size, font: this.sans, color: INK });
        if (l) this.page.drawText(l, { x: M + 10, y: y + size * 0.3, size, font: this.sans, color: INK });
      });
      y -= 4;
    }
    this.y = top - h - 10;
  }

  image(img: PDFImage, maxH: number) {
    const s = Math.min(this.width / img.width, maxH / img.height, 1.5);
    const w = img.width * s;
    const h = img.height * s;
    this.ensure(h + 8);
    this.y -= h;
    this.page.drawImage(img, { x: M + (this.width - w) / 2, y: this.y, width: w, height: h });
    this.page.drawRectangle({ x: M + (this.width - w) / 2, y: this.y, width: w, height: h, borderColor: LINE, borderWidth: 0.5 });
    this.y -= 10;
  }
}

async function embedImage(doc: PDFDocument, f: LocalFile): Promise<PDFImage | null> {
  const bytes = new Uint8Array(await f.blob.arrayBuffer());
  try {
    if (f.mime === "image/png") return await doc.embedPng(bytes);
    if (f.mime === "image/jpeg") return await doc.embedJpg(bytes);
  } catch {
    return null;
  }
  // other formats (webp, heic): re-encode to PNG for display where the browser can decode them
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") return null;
  try {
    const bmp = await createImageBitmap(f.blob);
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0);
    const png = await canvas.convertToBlob({ type: "image/png" });
    return await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
  } catch {
    return null;
  }
}

const COUNTRY = { in: "India", id: "Indonesia" } as const;

/**
 * Refuses (PdfSealError) to print a seal that does not belong to this manifest: the token must
 * verify for the manifest's hash, its time and TSA must be the ones given, the versions must agree,
 * and every file must be listed in the manifest (labels come from the manifest).
 */
export async function buildPdf(input: PdfInput, deps: PdfDeps = {}): Promise<Blob> {
  const { caseMeta: meta, rendered, files, manifest, seal } = input;
  const tz = meta.tz;
  const hash = await manifestSha256(manifest);
  const v = await (deps.verify ?? verifyTimestamp)(seal.tsr, hash);
  if (!v.ok || !v.tsaTime) throw new PdfSealError(`the time-stamp does not match this manifest: ${v.reason ?? "unknown"}`);
  if (v.tsaTime.getTime() !== new Date(seal.tsaTime).getTime() || v.tsa !== seal.tsa) throw new PdfSealError("the seal details differ from the time-stamp");
  if (seal.version !== manifest.version) throw new PdfSealError("the seal is for another version");
  const labels = new Map<string, string>();
  for (const f of files) {
    const m = manifest.files.find((x) => x.sha256 === f.sha256 && x.kind === f.kind);
    if (!m) throw new PdfSealError("a file is not in the sealed manifest");
    labels.set(f.id, m.name);
  }
  const sealedAt = fmtTime(seal.tsaTime, tz);

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = input.fonts ?? (await defaultFonts());
  const sans = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const mono = await doc.embedFont(StandardFonts.Courier);
  const when = new Date(seal.tsaTime);
  doc.setTitle(`Evidence pack v${manifest.version}`);
  doc.setSubject(`Manifest SHA-256 ${hash}`);
  doc.setProducer("HourSeal");
  doc.setCreator("HourSeal");
  if (!Number.isNaN(when.getTime())) {
    doc.setCreationDate(when);
    doc.setModificationDate(when);
  }

  const w = new Writer(doc, sans, bold, mono);

  // ---- page 1: summary ----
  // the pack's seal, the same case seal the Sealed page presses from this manifest's SHA-256 (sealShape, a 104-unit box
  // around its centre), as vectors at the top right; the lines beside it keep clear of it
  const STAMP = 76;
  const stamp = sealShape(hash);
  const unit = STAMP / 104;
  const cx = A4[0] - M - STAMP / 2;
  const cy = A4[1] - M - STAMP / 2;
  // drawSvgPath reads SVG coordinates (y down) from the given origin
  w.page.drawSvgPath(stamp.edge, { x: cx, y: cy, scale: unit, color: PETROL, borderWidth: 0 });
  w.page.drawCircle({ x: cx, y: cy, size: stamp.ring.r * unit, borderColor: WHITE, borderWidth: 0.7 * unit, borderOpacity: 0.55 });
  for (const m of stamp.ticks)
    w.page.drawLine({
      start: { x: cx + m.x1 * unit, y: cy - m.y1 * unit },
      end: { x: cx + m.x2 * unit, y: cy - m.y2 * unit },
      thickness: 1.1 * unit,
      color: WHITE,
      lineCap: LineCapStyle.Round,
    });
  w.page.drawSvgPath(stamp.hourglass.d, { x: cx, y: cy, scale: unit * stamp.hourglass.scale, color: WHITE, borderWidth: 0 });
  w.pad = STAMP + 12;
  w.text("Evidence pack", { font: bold, size: 22, gap: 2 });
  w.text(`Sealed summary for police and the bank, version ${manifest.version}`, { color: MUTED, gap: 10 });
  w.label("Case");
  w.text(manifest.caseId, { font: mono, size: 10 });
  w.text(`${COUNTRY[meta.country]}, reported by the ${meta.role === "victim" ? "victim" : "victim's family"}`, { gap: 0 });
  w.text(`Case opened ${fmtTime(meta.openedAt, tz)}`, { gap: 8 });
  w.pad = 0;
  w.label("Sealed at (independent time-stamp authority's clock)");
  w.text(sealedAt, { font: bold, size: 11, gap: 0 });
  w.text(`by ${seal.tsa}, an RFC 3161 time-stamp authority`, { gap: 8 });
  w.label("Pack fingerprint (SHA-256 of the sealed manifest)");
  w.text(hash, { font: mono, size: 9.5, gap: 8 });
  w.label("Check it at");
  w.text(seal.verifyUrl, { font: mono, size: 9.5, gap: 8 });
  if (manifest.prevPackId) {
    w.label("Earlier version");
    w.text(`This version replaces version ${manifest.version - 1} (pack ${manifest.prevPackId}). Files sealed in earlier versions still check against those versions.`, { gap: 8 });
  }
  w.label(`Files sealed (${manifest.files.length})`);
  for (const f of manifest.files) w.text(`${f.name}, ${humanSize(f.size)}`, { size: 9.5, gap: 0 });
  w.y -= 10;

  const n = manifest.files.length;
  w.box("What this proves", [
    `The ${n} file${n === 1 ? "" : "s"} listed here ${n === 1 ? "is" : "are"} byte for byte the same as the file${n === 1 ? "" : "s"} sealed at ${sealedAt}. ${seal.tsa}, an independent time-stamp authority, signed the pack fingerprint above at that time, from its own clock.`,
    "Anyone can check a file at the link above: the page computes the file's SHA-256 on their own device and compares it with the sealed list. Changing even one byte of a file makes the check fail.",
    "The confirmed details in the report were fixed at the same time: their salted SHA-256 (fieldsSha256 in the appendix) is part of the sealed manifest; the salt and fields.json in this PDF recompute it.",
  ]);
  w.box("What it doesn't prove", [
    "That the chat or the receipts are genuine, or who wrote or sent the messages. The seal shows only that these exact files existed, unchanged, by the sealed time.",
    "That the details read from the files are correct: they were extracted on the reporter's device and confirmed by the reporter.",
    "Anything about the files before they were sealed, or that no other evidence exists.",
    "The device time in the appendix (sealedAtClient) is the reporter's own clock; only the time-stamp authority's time is independent.",
  ]);

  // ---- the report ----
  w.newPage();
  w.heading(rendered.channelName, 16); // no colon label (taste-7 ruling 4)
  if (rendered.callCard) {
    w.heading(`Call ${rendered.callCard.number}: what to say`, 12);
    for (const l of rendered.callCard.lines) {
      w.text(l.text + (l.missing ? "  (missing: check before calling)" : ""), { indent: 8, gap: 2 });
      if (l.note) w.text(l.note, { size: 8.5, color: MUTED, indent: 16, gap: 2 });
    }
    w.rule();
  }
  for (const form of rendered.forms) {
    w.heading(form.title, 12);
    for (const note of form.notes ?? []) w.text(note, { size: 9, color: MUTED });
    // a step is its number (from its place in the form), then its name: no "Step 1:" colon label (taste-7 ruling 4)
    for (const [i, step] of form.steps.entries()) {
      w.text(`${step.n ?? i + 1}  ${step.title.replace(/^Step \d+:\s*/, "")}`, { font: bold, size: 10.5, gap: 2 });
      for (const f of step.fields) {
        w.text(`${f.label}${f.optional ? " (optional)" : ""}`, { size: 8.5, color: MUTED, indent: 8, gap: 0 });
        w.text(f.value + (f.missing ? "  (missing)" : ""), { indent: 8, gap: 2 });
        if (f.note) w.text(f.note, { size: 8.5, color: MUTED, indent: 16, gap: 2 });
      }
    }
    w.rule();
  }
  const fill = (s: string) => fillSeal(s, { verifyUrl: seal.verifyUrl, tsaTime: seal.tsaTime, tsa: seal.tsa }, tz);
  for (const letter of rendered.letters) {
    w.heading(letter.title, 12);
    w.text(fill(letter.text));
    w.rule();
  }
  if (rendered.deadlines.length) {
    w.heading("Deadlines", 12);
    for (const d of rendered.deadlines) w.text(`${d.label}: ${fmtTime(d.due, tz)}${d.approx ? " (approximate)" : ""}`, { indent: 8, gap: 2 });
  }

  // ---- images ----
  for (const f of files) {
    if (f.kind === "chat_export") continue;
    const label = labels.get(f.id)!;
    w.newPage();
    w.heading(`${f.kind === "receipt" ? "Receipt" : "Screenshot"}: ${label}`, 13);
    const img = await embedImage(doc, f);
    if (img) w.image(img, A4[1] - 2 * M - FOOT - 160);
    else w.text("This file's format cannot be shown in a PDF. Check the original file at the verify link.", { color: MUTED });
    w.label("SHA-256 of the original file");
    w.text(f.sha256, { font: mono, size: 9.5, gap: 4 });
    w.text("The picture above is a copy for reading. The hash is of the original file: check the original at the verify link, not this picture.", { size: 8.5, color: MUTED });
  }

  // ---- appendix: the manifest ----
  w.newPage();
  w.heading("Appendix: the sealed manifest", 14);
  w.text("This is exactly what was time-stamped (also attached to this PDF as manifest.json, byte for byte). Its SHA-256 is the pack fingerprint.", { size: 9.5, gap: 8 });
  const kv: Array<[string, string, boolean]> = [
    ["Manifest SHA-256", hash, true],
    ["Case", manifest.caseId, true],
    ["Version", String(manifest.version), false],
    ["Previous pack", manifest.prevPackId ?? "none (first version)", !!manifest.prevPackId],
    ["Playbook", manifest.playbookId, false],
    ["Device clock at sealing (sealedAtClient, not independent)", manifest.sealedAtClient, true],
    ["Confirmed details SHA-256 (fieldsSha256, salted)", manifest.fieldsSha256, true],
    ...(input.fieldsSalt ? ([["Salt for the confirmed details (not in the manifest; recomputes fieldsSha256 with fields.json)", input.fieldsSalt, true]] as Array<[string, string, boolean]>) : []),
    ["Time-stamp authority", seal.tsa, false],
    ["Time-stamp time (from the signed token)", seal.tsaTime, true],
  ];
  for (const [k, v, isMono] of kv) {
    w.label(k);
    w.text(v, { font: isMono ? mono : sans, size: 9.5, gap: 4 });
  }
  w.y -= 4;
  w.text("Files", { font: bold, size: 11, gap: 2 });
  for (const f of manifest.files) {
    w.text(`${f.name}: ${f.kind}, ${f.mime}, ${f.size} bytes`, { size: 9.5, gap: 0 });
    w.text(f.sha256, { font: mono, size: 9, gap: 4 });
  }
  w.y -= 4;
  w.text("Check without HourSeal", { font: bold, size: 11, gap: 2 });
  w.text("Save the attachments manifest.json and timestamp.tsr from this PDF, then run (with the TSA's root certificate):", { size: 9.5 });
  w.text("openssl ts -verify -in timestamp.tsr -data manifest.json -CAfile tsa-root.pem", { font: mono, size: 8.5 });
  w.text("and compare each original file's SHA-256 (sha256sum <file>) with the list above. fields.json, when attached, holds the salt and the confirmed details as sealed: its SHA-256 is fieldsSha256. The salt is random and is never on the server, so the public manifest's fieldsSha256 cannot be matched by guessing an amount or a reference.", { size: 9.5 });

  // ---- footers ----
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(`Page ${i + 1} of ${pages.length}`, { x: M, y: FOOT - 12, size: 8, font: sans, color: MUTED });
    const foot = `pack ${hash}`;
    p.drawText(foot, { x: A4[0] - M - mono.widthOfTextAtSize(foot, 7), y: FOOT - 12, size: 7, font: mono, color: MUTED });
  });

  // ---- attachments ----
  const at = Number.isNaN(when.getTime()) ? new Date(0) : when;
  await doc.attach(canonicalBytes(manifest), "manifest.json", {
    mimeType: "application/json", description: "The sealed manifest, byte for byte", creationDate: at, modificationDate: at,
  });
  await doc.attach(base64ToBytes(seal.tsr), "timestamp.tsr", {
    mimeType: "application/timestamp-reply", description: "RFC 3161 time-stamp reply for manifest.json", creationDate: at, modificationDate: at,
  });
  if (input.fields && input.fieldsSalt) {
    const { bytes, sha256 } = await fieldsDigest(input.fields, input.fieldsSalt);
    if (sha256 !== manifest.fieldsSha256) throw new Error("the fields do not match the sealed manifest");
    await doc.attach(bytes, "fields.json", {
      mimeType: "application/json", description: "The confirmed details as sealed (SHA-256 = fieldsSha256)", creationDate: at, modificationDate: at,
    });
  }

  const out = await doc.save();
  return new Blob([out.slice()], { type: "application/pdf" });
}
