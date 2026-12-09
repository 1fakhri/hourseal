// Copies OCR assets from node_modules into public/ so the browser loads them from our own origin
// (no third-party CDN at runtime). Output is generated at install/build time and gitignored.
import { cpSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const tessdata = join(root, "public", "tessdata");
const tess = join(root, "public", "tesseract");
mkdirSync(tessdata, { recursive: true });
mkdirSync(tess, { recursive: true });

// the LSTM "fast" models (vendor/tessdata_fast/README.txt): a third smaller than best_int, same reads on our receipts
for (const lang of ["eng", "ind"]) {
  const src = join(root, "vendor", "tessdata_fast", `${lang}.traineddata.gz`);
  if (!existsSync(src)) throw new Error(`missing traineddata: ${src}`);
  cpSync(src, join(tessdata, `${lang}.traineddata.gz`));
}
cpSync(join(nm, "tesseract.js", "dist", "worker.min.js"), join(tess, "worker.min.js"));
const core = join(nm, "tesseract.js-core");
for (const f of readdirSync(core)) {
  if (/^tesseract-core.*\.(js|wasm)$/.test(f)) cpSync(join(core, f), join(tess, f));
}
console.log("copy-tessdata: ok");
