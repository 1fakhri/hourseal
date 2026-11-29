"use client";
// Client-only OCR wrapper. The tesseract worker, core and traineddata are all served from our own
// origin (public/tesseract, public/tessdata; see scripts/copy-tessdata.mjs). Nothing leaves the device.
import type { Worker } from "tesseract.js";
import { assertAcceptableImage, createSerialEngine, fitSize } from "./guard";
import type { OcrResult } from "./receipt";

export type OcrLang = "eng" | "ind";

const run = createSerialEngine<Worker>({
  create: async (key) => {
    const origin = window.location.origin;
    const { createWorker } = await import("tesseract.js");
    return createWorker(key.split("+"), 1, {
      langPath: `${origin}/tessdata`,
      workerPath: `${origin}/tesseract/worker.min.js`,
      corePath: `${origin}/tesseract`,
      gzip: true,
    });
  },
  terminate: (w) => w.terminate(),
});

/** Decodes to check dimensions; downsizes (canvas) when the long side exceeds the cap. */
async function prepare(file: Blob): Promise<Blob> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("Could not read this image (corrupt or unsupported).");
  }
  try {
    const target = fitSize(bmp.width, bmp.height);
    if (!target) return file;
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not resize this image.");
    ctx.drawImage(bmp, 0, 0, target.width, target.height);
    return await new Promise<Blob>((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not resize this image."))), "image/png"),
    );
  } finally {
    bmp.close();
  }
}

export async function ocrImage(file: Blob, langs: OcrLang[]): Promise<OcrResult> {
  if (typeof window === "undefined") throw new Error("ocrImage is client-only");
  assertAcceptableImage(file);
  const img = await prepare(file);
  const key = [...new Set(langs)].sort().join("+") || "eng";
  return run(key, async (worker) => {
    const { data } = await worker.recognize(img, {}, { blocks: true });
    const words: OcrResult["words"] = [];
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const w of l.words) words.push({ text: w.text, bbox: { ...w.bbox }, conf: w.confidence });
    return { text: data.text, words };
  });
}
