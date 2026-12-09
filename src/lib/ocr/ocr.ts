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

/**
 * The reader's engine (public/tesseract): the variant the worker would pick itself (getCore.js), named exactly so the
 * worker loads the file we prefetched. `raw` is the file's size (what a decoded response counts up to), `wire` about
 * what it costs to download (gzip), the size the screens show.
 */
const CORE = {
  "tesseract-core-relaxedsimd-lstm.wasm.js": { raw: 3_905_767, wire: 1_457_906 },
  "tesseract-core-simd-lstm.wasm.js": { raw: 3_899_472, wire: 1_456_421 },
  "tesseract-core-lstm.wasm.js": { raw: 3_896_484, wire: 1_455_603 },
} as const;
type CoreFile = keyof typeof CORE;
export async function coreFile(): Promise<CoreFile> {
  const { relaxedSimd, simd } = await import("wasm-feature-detect");
  if (await relaxedSimd()) return "tesseract-core-relaxedsimd-lstm.wasm.js";
  if (await simd()) return "tesseract-core-simd-lstm.wasm.js";
  return "tesseract-core-lstm.wasm.js";
}

/**
 * The first-time download of the reader, for the screens: bytes of the models and the engine together (as downloaded),
 * and whether the reader is ready. Once every byte is in, the reader still starts up (a short second phase).
 */
export type OcrLoad = { loaded: number; total: number; ready: boolean };
let load: OcrLoad = { loaded: 0, total: 0, ready: false };
const listeners = new Set<() => void>();
type Part = OcrLang | "core";
const got = new Map<Part, { loaded: number; total: number }>();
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
 * Download one part into the browser's HTTP cache, where the reader's own request finds it (a revalidation, not a
 * second download), counting progress in download bytes. A compressed response is read decoded, so it counts up to
 * the file's `raw` size and shows as the same share of `wire`. Resolves to the bytes read.
 */
async function download(part: Part, url: string, raw: number, wire: number): Promise<number> {
  got.set(part, { loaded: 0, total: wire });
  report();
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Could not download the receipt reader (${res.status}).`);
  const sent = Number(res.headers.get("content-length"));
  const plain = !res.headers.get("content-encoding") && sent > 0;
  const [full, shown] = plain ? [sent, sent] : [raw, wire];
  if (shown !== wire) got.set(part, { loaded: 0, total: shown });
  let loaded = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    loaded += value.length;
    got.set(part, { loaded: Math.round((Math.min(loaded, full) / full) * shown), total: shown });
    report();
  }
  got.set(part, { loaded: shown, total: shown });
  report();
  return loaded;
}

/** One download per part per page; a failed one is tried again next time. */
const fetching = new Map<Part, Promise<number>>();
function once(part: Part, start: () => Promise<number>): Promise<number> {
  let p = fetching.get(part);
  if (!p) {
    p = start();
    p.catch(() => fetching.delete(part));
    fetching.set(part, p);
  }
  return p;
}

/** A model, with progress (ocrLoad); skipped when Tesseract has it saved. Resolves to the bytes read (0 when saved). */
export function model(lang: OcrLang): Promise<number> {
  return once(lang, async () => {
    if (await cached(lang)) {
      got.set(lang, { loaded: SIZE[lang], total: SIZE[lang] });
      report();
      return 0;
    }
    return download(lang, `${window.location.origin}/tessdata/${lang}.traineddata.gz`, SIZE[lang], SIZE[lang]);
  });
}

/** The engine, with progress, alongside the models (it is about 40% of a first load). */
export function core(file: CoreFile): Promise<number> {
  return once("core", () => download("core", `${window.location.origin}/tesseract/${file}`, CORE[file].raw, CORE[file].wire));
}

const run = createSerialEngine<Worker>({
  create: async (key) => {
    const origin = window.location.origin;
    const langs = key.split("+") as OcrLang[];
    report(false);
    // the models and the engine download side by side (with progress), the reader's code alongside; a failed
    // download still lets the reader try on its own
    const file = await coreFile().catch(() => "tesseract-core-lstm.wasm.js" as const);
    const [{ createWorker }] = await Promise.all([import("tesseract.js"), core(file).catch(() => 0), ...langs.map((l) => model(l).catch(() => 0))]);
    const worker = await createWorker(langs, 1, {
      langPath: `${origin}/tessdata`,
      cachePath: CACHE,
      workerPath: `${origin}/tesseract/worker.min.js`,
      corePath: `${origin}/tesseract/${file}`,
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
