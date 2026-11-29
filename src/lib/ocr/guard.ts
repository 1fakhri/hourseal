// Input checks for OCR, kept free of tesseract/DOM so they are unit-testable.
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_SIDE = 2400;
export const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp"];

/** Rejects by size and MIME type, before any decoding. */
export function assertAcceptableImage(file: { size: number; type: string }): void {
  if (!ALLOWED_MIME.includes(file.type)) throw new Error("Unsupported image type: use PNG, JPEG or WebP.");
  if (file.size > MAX_BYTES) throw new Error("Image is too large (max 10 MB).");
  if (file.size === 0) throw new Error("Image is empty.");
}

/** Target size so the long side is at most MAX_SIDE; null when no resize is needed. */
export function fitSize(w: number, h: number, max = MAX_SIDE): { width: number; height: number } | null {
  if (!(w > 0) || !(h > 0)) throw new Error("Image has no size.");
  const long = Math.max(w, h);
  if (long <= max) return null;
  const s = max / long;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/**
 * Runs jobs one at a time. A job that needs a different worker key replaces the worker only after
 * the previous job has settled, so a recognize in flight is never terminated.
 */
export type Recognizer<W> = {
  create: (key: string) => Promise<W>;
  terminate: (w: W) => Promise<unknown>;
};

export function createSerialEngine<W>(r: Recognizer<W>) {
  let tail: Promise<unknown> = Promise.resolve();
  let worker: W | null = null;
  let key = "";
  return function run<T>(k: string, job: (w: W) => Promise<T>): Promise<T> {
    const p = tail.then(async () => {
      if (worker !== null && key !== k) {
        const old = worker;
        worker = null;
        await r.terminate(old).catch(() => {});
      }
      if (worker === null) {
        worker = await r.create(k);
        key = k;
      }
      return job(worker);
    });
    tail = p.catch(() => {});
    return p;
  };
}
