// Browser-only: re-encodes an image to JPEG under maxBytes (portal upload limits). Canvas re-encoding drops
// EXIF and other metadata, so the output carries none. Runs entirely on the device.
const MAX_SIDE = 3000; // never keep more pixels than a form upload needs
const QUALITIES = [0.85, 0.72, 0.6, 0.48, 0.36];
const MIN_SCALE = 0.1;

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the image"))), "image/jpeg", quality),
  );
}

export async function compressImage(file: Blob, maxBytes: number): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    let scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    let smallest: Blob | null = null;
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
        if (!smallest || blob.size < smallest.size) smallest = blob;
      }
      if (scale <= MIN_SCALE) return smallest!; // cannot get smaller: caller checks size
      scale = Math.max(MIN_SCALE, scale * 0.75);
    }
  } finally {
    bmp.close();
  }
}
