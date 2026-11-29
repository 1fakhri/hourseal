// Draws a demo receipt (lib/demo/timeline) as a PNG in the browser, in the same layout as the static samples
// (scripts/make-demo-receipt.mjs): 720 px wide, black text on white, large type. The text is set in the app's
// bundled Noto Sans (loaded with FontFace), so every phone draws the same glyphs and the on-device OCR reads it as
// reliably as the static sample.
import type { DemoReceipt } from "./timeline";

const W = 720;
const PAD_X = 44;
const FAMILY = "GH Receipt";
let fontsReady: Promise<string> | null = null;

function loadFonts(): Promise<string> {
  fontsReady ??= (async () => {
    try {
      const faces = [new FontFace(FAMILY, "url(/fonts/NotoSans-Regular.ttf)", { weight: "400" }), new FontFace(FAMILY, "url(/fonts/NotoSans-Bold.ttf)", { weight: "700" })];
      await Promise.all(faces.map(async (f) => document.fonts.add(await f.load())));
      return `"${FAMILY}"`;
    } catch {
      return "Arial, Helvetica, sans-serif";
    }
  })();
  return fontsReady;
}

type Line = { text: string; size: number; weight: 400 | 700; color: string; align: "left" | "center"; before: number; after: number };

export async function drawReceipt(r: DemoReceipt): Promise<Blob> {
  const family = await loadFonts();
  const head: Line[] =
    r.style === "upi"
      ? [
          { text: "Payment successful", size: 34, weight: 700, color: "#1b8a3a", align: "center", before: 12, after: 8 },
          { text: r.amount, size: 84, weight: 700, color: "#111111", align: "center", before: 12, after: 30 },
          { text: r.heading[0], size: 28, weight: 400, color: "#111111", align: "center", before: 0, after: 8 },
          { text: r.heading[1], size: 24, weight: 400, color: "#555555", align: "center", before: 0, after: 34 },
        ]
      : [
          { text: r.heading[0], size: 30, weight: 700, color: "#0a4da2", align: "left", before: 0, after: 6 },
          { text: r.heading[1], size: 36, weight: 700, color: "#111111", align: "left", before: 18, after: 6 },
          { text: r.amount, size: 64, weight: 700, color: "#111111", align: "left", before: 12, after: 28 },
        ];
  const lh = (size: number) => Math.round(size * 1.15);
  const ROW = 14 + lh(26) + 14 + 1;
  const height = 48 + head.reduce((n, l) => n + l.before + lh(l.size) + l.after, 0) + r.rows.length * ROW + 48;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, height);
  ctx.textBaseline = "alphabetic";

  let y = 48;
  for (const l of head) {
    y += l.before;
    ctx.font = `${l.weight} ${l.size}px ${family}`;
    ctx.fillStyle = l.color;
    ctx.textAlign = l.align;
    ctx.fillText(l.text, l.align === "center" ? W / 2 : PAD_X, y + Math.round(l.size * 0.92));
    y += lh(l.size) + l.after;
  }
  for (const [label, value] of r.rows) {
    const base = y + 14 + Math.round(26 * 0.92);
    ctx.textAlign = "left";
    ctx.font = `400 26px ${family}`;
    ctx.fillStyle = "#555555";
    ctx.fillText(label, PAD_X, base);
    ctx.textAlign = "right";
    ctx.font = `700 26px ${family}`;
    ctx.fillStyle = "#111111";
    ctx.fillText(value, W - PAD_X, base);
    y += ROW;
    ctx.fillStyle = "#e6e6e6";
    ctx.fillRect(PAD_X, y - 1, W - 2 * PAD_X, 1);
  }
  ctx.textAlign = "right";
  ctx.font = `400 15px ${family}`;
  ctx.fillStyle = "#9a9a9a";
  ctx.fillText("DEMO DATA", W - 16, height - 12);

  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("receipt image"))), "image/png"));
}
