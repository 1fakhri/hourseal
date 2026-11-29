// Makes a demo receipt PNG in the browser for this case (lib/demo/timeline): the static sample in /demo, pixel for
// pixel, with only the rows that change (the time, and in Indonesia the reference number that encodes it) painted
// over and redrawn in the bundled Noto Sans bold. Everything the on-device OCR already reads reliably on the sample
// (the amount with its rupee sign, the payee, the UTR, the account) stays exactly as it was; the redrawn values are
// plain digits and letters, which OCR reads in any clean sans.
import type { DemoReceipt } from "./timeline";

const PAD_X = 44;
const FAMILY = "GH Receipt";
let fontReady: Promise<string> | null = null;

function loadFont(): Promise<string> {
  fontReady ??= (async () => {
    try {
      const face = new FontFace(FAMILY, "url(/fonts/NotoSans-Bold.ttf)", { weight: "700" });
      document.fonts.add(await face.load());
      return `"${FAMILY}"`;
    } catch {
      return "Arial, Helvetica, sans-serif";
    }
  })();
  return fontReady;
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  await img.decode();
  return img;
}

/** The y of each row's bottom border: the light grey rule across the whole row (grey at the left, middle and right). */
function rowBorders(ctx: CanvasRenderingContext2D, width: number, height: number): number[] {
  const cols = [PAD_X + 4, Math.round(width / 2), width - PAD_X - 4].map((x) => ctx.getImageData(x, 0, 1, height).data);
  const grey = (d: Uint8ClampedArray, y: number) => {
    const [r, g, b] = [d[y * 4], d[y * 4 + 1], d[y * 4 + 2]];
    return r > 215 && r < 240 && Math.abs(r - g) < 4 && Math.abs(r - b) < 4;
  };
  const ys: number[] = [];
  for (let y = 0; y < height; y++) {
    if (cols.every((d) => grey(d, y)) && (ys.length === 0 || y - ys[ys.length - 1] > 4)) ys.push(y);
  }
  return ys;
}

export async function drawReceipt(r: DemoReceipt): Promise<Blob> {
  const [family, img] = await Promise.all([loadFont(), loadImage(`/demo/${r.name}`)]);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);

  const borders = rowBorders(ctx, canvas.width, canvas.height);
  if (borders.length !== r.rows.length) throw new Error("demo receipt layout");
  const rowH = borders[1] - borders[0];
  for (const i of r.changed) {
    const top = (i === 0 ? borders[0] - rowH : borders[i - 1]) + 2;
    const bottom = borders[i] - 1;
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
