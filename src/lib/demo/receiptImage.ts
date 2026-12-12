// Makes a demo receipt PNG in the browser for this case (lib/demo/timeline): the static sample in /demo, pixel for
// pixel, with only the rows that change (the time, and in Indonesia the reference number that encodes it) painted
// over and redrawn in the bundled Noto Sans bold. Everything the on-device OCR already reads reliably on the sample
// (the amount with its rupee sign, the payee, the UTR, the account) stays exactly as it was; the redrawn values are
// plain digits and letters, which OCR reads in any clean sans.
//
// The rows are at fixed positions of the known template (measured from the static files; receiptImage.test.ts checks
// them against the PNGs), so no pixel is read back: colour management (Safari, iOS) cannot move them. If anything
// fails, the static sample is used as it is, so the demo never breaks.
import type { DemoReceipt } from "./timeline";

const PAD_X = 44;
const FAMILY = "GH Receipt";

/** The y of each row's bottom rule in the static samples (scripts/make-demo-receipt.mjs, make-demo-files.mjs). */
export const RECEIPT_RULES: Record<string, number[]> = {
  "in-receipt.png": [399, 459, 519, 579, 639],
  "id-receipt-1.png": [315, 375, 435, 495, 555, 615, 675],
  "id-receipt-2.png": [315, 375, 435, 495, 555, 615, 675],
};

/**
 * Noto Sans bold cut to the characters a redrawn row can hold (Basic Latin, ₹ and a little punctuation): 10 KB, not the
 * 617 KB face the PDFs embed, so the first demo visit is not held up by it (R6 review). A download that fails or takes
 * longer than FONT_TIMEOUT_MS draws in Arial instead, and the next receipt (or "Try again") asks for the font again, so
 * a stalled request never stalls the sample files.
 */
const FONT_URL = "/fonts/NotoSans-Bold-receipt.woff2";
const FONT_TIMEOUT_MS = 8_000;
const FALLBACK = "Arial, Helvetica, sans-serif";
let fontReady: Promise<string> | null = null;
function loadFont(): Promise<string> {
  fontReady ??= (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const face = new FontFace(FAMILY, `url(${FONT_URL}) format("woff2")`, { weight: "700" });
      const loaded = await Promise.race([
        face.load(),
        new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(new Error("font timed out")), FONT_TIMEOUT_MS);
        }),
      ]);
      document.fonts.add(loaded);
      return `"${FAMILY}"`;
    } catch {
      fontReady = null;
      return FALLBACK;
    } finally {
      clearTimeout(timer);
    }
  })();
  return fontReady;
}

async function staticReceipt(name: string): Promise<Blob> {
  const res = await fetch(`/demo/${name}`);
  if (!res.ok) throw new Error("demo file missing");
  return res.blob();
}

async function redraw(r: DemoReceipt, sample: Blob): Promise<Blob> {
  const rules = RECEIPT_RULES[r.name];
  if (!rules || rules.length !== r.rows.length) throw new Error("demo receipt layout");
  const [family, bitmap] = await Promise.all([loadFont(), createImageBitmap(sample)]);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0);
  const rowH = rules[1] - rules[0];
  for (const i of r.changed) {
    const top = (i === 0 ? rules[0] - rowH : rules[i - 1]) + 2;
    const bottom = rules[i] - 1;
    // the value sits on the right; the label on the left is kept as it is
    const x0 = Math.round(canvas.width * 0.42);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x0, top, canvas.width - x0, bottom - top);
    ctx.font = `700 26px ${family}`;
    ctx.fillStyle = "#111111";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(r.rows[i][1], canvas.width - PAD_X, Math.round((top + bottom) / 2) + 1);
  }
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("receipt image"))), "image/png"));
}

/** This case's receipt; the static sample when it cannot be drawn (the case keeps its own payment time). */
export async function drawReceipt(r: DemoReceipt): Promise<Blob> {
  const sample = await staticReceipt(r.name);
  try {
    return await redraw(r, sample);
  } catch {
    return sample;
  }
}
