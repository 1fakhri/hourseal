// F3 round 1: the demo receipt is redrawn at fixed row positions; they must match the static samples in /demo.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import zlib from "node:zlib";
import { RECEIPT_RULES } from "./receiptImage";
import { demoReceipts } from "./timeline";

// a minimal PNG decoder (8-bit RGB / RGBA, the five filters): enough for our own static samples
function decode(buf: Buffer) {
  let pos = 8, w = 0, h = 0, ct = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(w * h * bpp);
  const stride = w * bpp;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const r = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v;
      if (f === 0) v = r; else if (f === 1) v = r + a; else if (f === 2) v = r + b; else if (f === 3) v = r + ((a + b) >> 1);
      else { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = r + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, px: (x: number, y: number) => [out[(y * w + x) * bpp], out[(y * w + x) * bpp + 1], out[(y * w + x) * bpp + 2]] };
}

describe("RECEIPT_RULES", () => {
  for (const [name, rules] of Object.entries(RECEIPT_RULES)) {
    it(name, () => {
      const img = decode(readFileSync(resolve(process.cwd(), "public/demo", name)));
      const ys: number[] = [];
      for (let y = 0; y < img.h; y++) {
        const ok = [48, 360, 672].every((x) => {
          const [r, g, b] = img.px(x, y);
          return r > 215 && r < 240 && Math.abs(r - g) < 4 && Math.abs(r - b) < 4;
        });
        if (ok && (!ys.length || y - ys[ys.length - 1] > 4)) ys.push(y);
      }
      expect(ys).toEqual(rules);
    });
  }
  it("covers every demo receipt and its rows", () => {
    for (const r of [...demoReceipts("in", "2026-11-30T09:35:00Z"), ...demoReceipts("id", "2026-11-30T09:35:00Z")]) expect(RECEIPT_RULES[r.name]).toHaveLength(r.rows.length);
  });
});
