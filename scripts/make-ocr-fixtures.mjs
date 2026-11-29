// One-off: runs real OCR (Node) on the demo receipts and stores the JSON used by unit tests.
// Pass image names to redo only those (node scripts/make-ocr-fixtures.mjs id-receipt-2).
import { createWorker } from "tesseract.js";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fx = join(root, "src/lib/ocr/__fixtures__");
mkdirSync(fx, { recursive: true });
const only = process.argv.slice(2);
const all = [["in-receipt", ["eng"], "upi-receipt"], ["id-receipt-1", ["eng", "ind"], "bca-receipt"], ["id-receipt-2", ["eng", "ind"], "bca-receipt-2"]];
for (const [img, langs, out] of all.filter(([img]) => !only.length || only.includes(img))) {
  const w = await createWorker(langs, 1, { langPath: join(root, "public/tessdata"), cachePath: join(root, ".tess-cache") });
  const { data } = await w.recognize(join(root, "public/demo", img + ".png"), {}, { blocks: true });
  const words = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words)
    words.push({ text: wd.text, bbox: wd.bbox, conf: wd.confidence });
  writeFileSync(join(fx, out + ".ocr.json"), JSON.stringify({ text: data.text, words }, null, 1));
  await w.terminate();
}
