"use client";
// Client-only OCR wrapper. The tesseract worker, core and traineddata are all served from our own
// origin (public/tesseract, public/tessdata; see scripts/copy-tessdata.mjs). Nothing leaves the device.
import type { Worker } from "tesseract.js";
import type { OcrResult } from "./receipt";

export type OcrLang = "eng" | "ind";

let workerP: Promise<Worker> | null = null;
let workerKey = "";

async function getWorker(langs: OcrLang[]): Promise<Worker> {
  if (typeof window === "undefined") throw new Error("ocrImage is client-only");
  const key = [...new Set(langs)].sort().join("+") || "eng";
  if (workerP && workerKey === key) return workerP;
  if (workerP) {
    const old = workerP;
    workerP = null;
    void old.then((w) => w.terminate()).catch(() => {});
  }
  workerKey = key;
  const origin = window.location.origin;
  workerP = import("tesseract.js")
    .then(({ createWorker }) =>
      createWorker(key.split("+"), 1, {
        langPath: `${origin}/tessdata`,
        workerPath: `${origin}/tesseract/worker.min.js`,
        corePath: `${origin}/tesseract`,
        gzip: true,
      }),
    )
    .catch((e) => {
      workerP = null;
      throw e;
    });
  return workerP;
}

export async function ocrImage(file: Blob, langs: OcrLang[]): Promise<OcrResult> {
  const worker = await getWorker(langs);
  const { data } = await worker.recognize(file, {}, { blocks: true });
  const words: OcrResult["words"] = [];
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines)
        for (const w of l.words) words.push({ text: w.text, bbox: { ...w.bbox }, conf: w.confidence });
  return { text: data.text, words };
}
