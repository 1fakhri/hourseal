// @vitest-environment jsdom
// The reader's first download (models and engine) reports its progress byte by byte, and a failed download is tried again.
import { afterEach, describe, expect, it, vi } from "vitest";
import { core, model, ocrLoad, onOcrLoad } from "./ocr";

const stream = (chunks: number[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const n of chunks) c.enqueue(new Uint8Array(n).fill(7));
      c.close();
    },
  });

afterEach(() => vi.unstubAllGlobals());

describe("the receipt reader's download", () => {
  it("reports bytes as they arrive, against the size the server gives", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream([400, 600]), { headers: { "content-length": "1000" } })));
    const seen: number[] = [];
    const off = onOcrLoad(() => seen.push(ocrLoad().loaded));
    const bytes = await model("eng");
    off();
    expect(bytes).toBe(1000);
    expect(seen).toContain(400);
    expect(ocrLoad()).toMatchObject({ loaded: 1000, total: 1000, ready: false });
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(`${window.location.origin}/tessdata/eng.traineddata.gz`);
  });

  it("the engine downloads alongside and counts in the total, as download bytes even when the response is compressed", async () => {
    const raw = 3_896_484;
    const wire = 1_455_603;
    const before = ocrLoad().total;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream([raw / 2, raw / 2]), { headers: { "content-encoding": "gzip" } })));
    const seen: number[] = [];
    const off = onOcrLoad(() => seen.push(ocrLoad().loaded));
    await core("tesseract-core-lstm.wasm.js");
    off();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(`${window.location.origin}/tesseract/tesseract-core-lstm.wasm.js`);
    // the total grew by what the engine costs to download, not by its decoded size
    expect(ocrLoad().total - before).toBe(wire);
    expect(seen.some((x) => Math.abs(x - (ocrLoad().loaded - wire / 2)) <= 1)).toBe(true);
    expect(ocrLoad().loaded).toBe(ocrLoad().total);
  });

  it("a failed download is not kept: the next read downloads again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 503 })));
    await expect(model("ind")).rejects.toThrow(/receipt reader/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream([10]))));
    await expect(model("ind")).resolves.toBe(10);
  });
});
