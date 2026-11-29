"use client";
import { useState } from "react";
import { compressImage } from "@/lib/images/compress";

// Builds a noisy (incompressible) PNG over 4 MB in the browser, compresses it to 1 MB, reports sizes.
async function noisyPng(w = 1400, h = 1000): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 65536) crypto.getRandomValues(img.data.subarray(i, i + 65536));
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  ctx.putImageData(img, 0, 0);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));
}

export default function CompressDemo() {
  const [r, setR] = useState({ inSize: "", outSize: "", outType: "", err: "" });
  const run = async () => {
    try {
      const png = await noisyPng();
      const out = await compressImage(png, 1024 * 1024);
      setR({ inSize: String(png.size), outSize: String(out.size), outType: out.type, err: "" });
    } catch (e) {
      setR((s) => ({ ...s, err: String(e), outSize: "error" }));
    }
  };
  const runTiny = async () => {
    try {
      await compressImage(await noisyPng(3000, 3000), 50 * 1024); // cannot fit while staying legible
      setR((x) => ({ ...x, err: "no error" }));
    } catch (e) {
      setR((x) => ({ ...x, err: String(e) }));
    }
  };
  return (
    <main className="p-6">
      <h1>Compress check</h1>
      <button data-testid="run" onClick={run}>Run</button>
      <button data-testid="run-tiny" onClick={runTiny}>Run tiny limit</button>
      {r.err && <p data-testid="err">{r.err}</p>}
      <p>in: <span data-testid="in-size">{r.inSize}</span></p>
      <p>out: <span data-testid="out-size">{r.outSize}</span></p>
      <p>type: <span data-testid="out-type">{r.outType}</span></p>
    </main>
  );
}
