// A print-ready PDF of one generated letter (the bank complaint, the police chronology), built on the device with
// pdf-lib and the embedded Noto Sans (it has ₹, which the standard PDF fonts cannot encode). A4, plain black text,
// the blanks kept as lines to write on. Nothing is uploaded.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import type { PdfFonts } from "./pdf";

const A4: [number, number] = [595.28, 841.89];
const M = 64;
const SIZE = 11;
const LH = SIZE * 1.5;

async function defaultFonts(): Promise<PdfFonts> {
  const get = async (p: string) => new Uint8Array(await (await fetch(p)).arrayBuffer());
  const [regular, bold] = await Promise.all([get("/fonts/NotoSans-Regular.ttf"), get("/fonts/NotoSans-Bold.ttf")]);
  return { regular, bold };
}

// zero-width and bidi control characters: dropped from printed text
const invisible = (cp: number) =>
  (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff;

function clean(s: string, supported: Set<number>): string {
  let r = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp === 9) r += "  ";
    else if (invisible(cp)) continue;
    else r += supported.has(cp) ? ch : "?";
  }
  return r;
}

function wrap(text: string, font: PDFFont, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (word === "") continue;
      const tryLine = line + word;
      if (font.widthOfTextAtSize(tryLine, SIZE) <= width) {
        line = tryLine;
        continue;
      }
      if (line.trim() !== "") lines.push(line.trimEnd());
      line = "";
      let rest = word.trimStart();
      while (rest && font.widthOfTextAtSize(rest, SIZE) > width) {
        let n = rest.length;
        while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), SIZE) > width) n--;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** The letter as an A4 PDF. The first line is set in bold when it is a heading in capitals ("KRONOLOGI KEJADIAN"). */
export async function buildLetterPdf(input: { title: string; text: string; lang: "en" | "id"; fonts?: PdfFonts }): Promise<Blob> {
  const fonts = input.fonts ?? (await defaultFonts());
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const sans = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  doc.setTitle(input.title);
  doc.setLanguage(input.lang === "id" ? "id-ID" : "en-IN");
  doc.setCreator("GoldenHour");
  doc.setProducer("GoldenHour");

  const supported = new Set(sans.getCharacterSet());
  const width = A4[0] - 2 * M;
  const text = clean(input.text, supported);
  const first = text.split("\n")[0] ?? "";
  const heading = first.length > 0 && first === first.toUpperCase() && /\p{Lu}/u.test(first);

  let page = doc.addPage(A4);
  let y = A4[1] - M;
  const lines = wrap(text, sans, width);
  lines.forEach((l, i) => {
    if (y - LH < M) {
      page = doc.addPage(A4);
      y = A4[1] - M;
    }
    y -= LH;
    const font = i === 0 && heading ? bold : sans;
    if (l) page.drawText(l, { x: M, y, size: SIZE, font, color: rgb(0.08, 0.08, 0.1) });
  });

  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}
