// F3: the bank letter and the police chronology download as a print-ready PDF, not a text file.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildLetterPdf } from "./letterPdf";

const root = resolve(import.meta.dirname, "../../..");
const fonts = {
  regular: new Uint8Array(readFileSync(resolve(root, "public/fonts/NotoSans-Regular.ttf"))),
  bold: new Uint8Array(readFileSync(resolve(root, "public/fonts/NotoSans-Bold.ttf"))),
};

async function textOf(blob: Blob): Promise<{ pages: number; text: string; size: number[] }> {
  const pdf = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false }).promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const c = await (await pdf.getPage(i)).getTextContent();
    text += c.items.map((x) => ("str" in x ? x.str : "")).join("\n") + "\n";
  }
  const p1 = await pdf.getPage(1);
  return { pages: pdf.numPages, text, size: [...p1.view] };
}

describe("buildLetterPdf", () => {
  it("is an A4 PDF with every line of the letter, ₹ included", async () => {
    const letter = ["Date: 20 Nov 2026", "", "Subject: Complaint about unauthorised transactions totalling ₹49,999.", "", "Acknowledgement number: ______________"].join("\n");
    const blob = await buildLetterPdf({ title: "Complaint letter to your bank", text: letter, lang: "en", fonts });
    expect(blob.type).toBe("application/pdf");
    const r = await textOf(blob);
    expect(r.size.map(Math.round)).toEqual([0, 0, 595, 842]);
    expect(r.text).toContain("Date: 20 Nov 2026");
    expect(r.text).toContain("₹49,999");
    expect(r.text).toContain("Acknowledgement number: ______________");
  });

  it("wraps long lines and adds pages", async () => {
    const long = Array.from({ length: 90 }, (_, i) => `${i + 1}. Pada 20 November 2026 pukul 21.41 WIB, saya mentransfer Rp 2.500.000 ke rekening 7712 0100 9834 105 (BRI) atas nama PT Layanan Nasabah.`).join("\n");
    const r = await textOf(await buildLetterPdf({ title: "Kronologi Kejadian", text: `KRONOLOGI KEJADIAN\n${long}`, lang: "id", fonts }));
    expect(r.pages).toBeGreaterThan(1);
    expect(r.text).toContain("KRONOLOGI KEJADIAN");
    expect(r.text).toContain("90. Pada 20 November 2026");
    // a long PDF: well under a second alone, but past vitest's 5 s default when every test file runs at once
  }, 20_000);
});
