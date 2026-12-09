// @vitest-environment jsdom
// The reader's first download reports its progress byte by byte, and a failed download is tried again.
import { afterEach, describe, expect, it, vi } from "vitest";
import { model, ocrLoad, onOcrLoad } from "./ocr";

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

  it("a failed download is not kept: the next read downloads again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 503 })));
    await expect(model("ind")).rejects.toThrow(/receipt reader/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream([10]))));
    await expect(model("ind")).resolves.toBe(10);
  });
});
