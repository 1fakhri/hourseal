"use client";
// Client-only OCR wrapper. The tesseract worker, core and traineddata are all served from our own
// origin (public/tesseract, public/tessdata; see scripts/copy-tessdata.mjs). Nothing leaves the device.
import type { Worker } from "tesseract.js";
import { assertAcceptableImage, createSerialEngine, fitSize } from "./guard";
import type { OcrResult } from "./receipt";

export type OcrLang = "eng" | "ind";

/**
 * The models (vendor/tessdata_fast). Tesseract keeps a model it downloaded in IndexedDB under this path, so a new
 * model gets a new path: an old cached one is never read again.
 */
const CACHE = "tessdata-fast";
/** gzipped bytes, for progress when the server does not say (a compressed response) */
const SIZE: Record<OcrLang, number> = { eng: 1_976_309, ind: 609_600 };

/** The first-time download of the reader, for the screens: bytes of the models, and whether the reader is ready. */
export type OcrLoad = { loaded: number; total: number; ready: boolean };
let load: OcrLoad = { loaded: 0, total: 0, ready: false };
const listeners = new Set<() => void>();
const got = new Map<OcrLang, { loaded: number; total: number }>();
function report(ready = load.ready) {
  let loaded = 0;
  let total = 0;
  for (const x of got.values()) {
    loaded += x.loaded;
    total += x.total;
  }
  load = { loaded, total, ready };
  for (const f of listeners) f();
}
export const ocrLoad = () => load;
export function onOcrLoad(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** Tesseract's own cache (idb-keyval's default store): a model it already saved is not downloaded again. */
function cached(lang: OcrLang): Promise<boolean> {
  return new Promise((res) => {
    try {
      const open = indexedDB.open("keyval-store");
      open.onupgradeneeded = () => open.result.createObjectStore("keyval");
      open.onerror = () => res(false);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const get = db.transaction("keyval").objectStore("keyval").count(`${CACHE}/${lang}.traineddata`);
          get.onsuccess = () => res(get.result > 0);
          get.onerror = () => res(false);
        } catch {
          res(false);
        } finally {
          db.close();
        }
      };
    } catch {
      res(false);
    }
  });
}

/**
 * Download a model with progress (ocrLoad) into the browser's HTTP cache, where the reader's own request finds it
 * (a revalidation, not a second download). Skipped when Tesseract has it saved. One download per model per page.
 * Resolves to the bytes counted (0 when it was saved already).
 */
const fetching = new Map<OcrLang, Promise<number>>();
export function model(lang: OcrLang): Promise<number> {
  let p = fetching.get(lang);
  if (!p) {
    p = (async () => {
      got.set(lang, { loaded: 0, total: SIZE[lang] });
      report();
      if (await cached(lang)) {
        got.set(lang, { loaded: SIZE[lang], total: SIZE[lang] });
        report();
        return 0;
      }
      const res = await fetch(`${window.location.origin}/tessdata/${lang}.traineddata.gz`);
      if (!res.ok || !res.body) throw new Error(`Could not download the receipt reader (${res.status}).`);
      const sent = Number(res.headers.get("content-length"));
      const total = !res.headers.get("content-encoding") && sent > 0 ? sent : SIZE[lang];
      let loaded = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.length;
        got.set(lang, { loaded: Math.min(loaded, total), total });
        report();
      }
      got.set(lang, { loaded: total, total });
      report();
      return loaded;
    })();
    p.catch(() => fetching.delete(lang)); // a failed download is tried again next time
    fetching.set(lang, p);
  }
  return p;
}

const run = createSerialEngine<Worker>({
  create: async (key) => {
    const origin = window.location.origin;
    const langs = key.split("+") as OcrLang[];
    report(false);
    // the models first (with progress), the reader's code alongside; a failed download still lets the reader try
    const [{ createWorker }] = await Promise.all([import("tesseract.js"), Promise.all(langs.map((l) => model(l).catch(() => 0)))]);
    const worker = await createWorker(langs, 1, {
      langPath: `${origin}/tessdata`,
      cachePath: CACHE,
      workerPath: `${origin}/tesseract/worker.min.js`,
      corePath: `${origin}/tesseract`,
      gzip: true,
    });
    report(true);
    return worker;
  },
  terminate: (w) => w.terminate(),
});

const keyOf = (langs: OcrLang[]) => [...new Set(langs)].sort().join("+") || "eng";

/**
 * Start the reader while the user picks files: the models download (with progress, see ocrLoad) and the worker starts,
 * so the first receipt reads straight away. Never throws: the real read tries again, and typing it in always works.
 */
export function preloadOcr(langs: OcrLang[]): void {
  if (typeof window === "undefined") return;
  void run(keyOf(langs), async () => undefined).catch(() => {});
}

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
  return run(keyOf(langs), async (worker) => {
    const { data } = await worker.recognize(img, {}, { blocks: true });
    const words: OcrResult["words"] = [];
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const w of l.words) words.push({ text: w.text, bbox: { ...w.bbox }, conf: w.confidence });
    return { text: data.text, words };
  });
}
