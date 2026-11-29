// Browser-only: re-encodes an image to JPEG under maxBytes (portal upload limits). Canvas re-encoding drops
// EXIF and other metadata, so the output carries none. Runs entirely on the device.
const MAX_SIDE = 3000; // never keep more pixels than a form upload needs
// Legibility floors: a receipt that is too small or too blurry is useless as evidence, so we stop and say so.
const QUALITIES = [0.85, 0.72, 0.6];
const MIN_LONG_SIDE = 1200; // px
export const TOO_LARGE_MESSAGE = "This image is too large to upload to IASC — crop it";

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the image"))), "image/jpeg", quality),
  );
}

export async function compressImage(file: Blob, maxBytes: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const long = Math.max(bmp.width, bmp.height);
    let scale = Math.min(1, MAX_SIDE / long);
    // never below half the original long side, or 1200 px, whichever is smaller
    const floor = Math.min(1, Math.min(0.5 * long, MIN_LONG_SIDE) / long);
    for (;;) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available");
      ctx.fillStyle = "#fff"; // JPEG has no transparency
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      for (const q of QUALITIES) {
        const blob = await toBlob(canvas, q);
        if (blob.size <= maxBytes) return blob;
      }
      if (scale <= floor) throw new Error(TOO_LARGE_MESSAGE);
      scale = Math.max(floor, scale * 0.75);
    }
  } finally {
    bmp.close();
  }
}
