// Sets each v3-check capture beside its mockup (plan-v3 "Acceptance procedure" step 5): for every <name>-<w>.png in
// pitch/screenshots/v3-check/<task>/, the mockup is build/mockups-v3/color/c/<name>-<w>.png if there is one (the Petrol
// ruling), else build/mockups-v3/shots/<name>-<w>.png. Both are drawn at the same CSS width, mockup left and app right,
// labelled, and the page is saved as compare-<name>-<w>.png in the same folder.
// Run: node scripts/v3-compare.mjs t1-shell
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const task = process.argv[2];
if (!task) {
  console.error("usage: node scripts/v3-compare.mjs <task>");
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const dir = resolve(root, "pitch/screenshots/v3-check", task);
const mockups = [resolve(root, "build/mockups-v3/color/c"), resolve(root, "build/mockups-v3/shots")];
if (!existsSync(dir)) {
  console.error(`no captures in ${dir}`);
  process.exit(1);
}

const shots = readdirSync(dir).filter((f) => /^(?!compare-).+-(\d+)(-full)?\.png$/.test(f));
const browser = await chromium.launch();
let made = 0;
try {
  for (const shot of shots) {
    const [, name, w, full = ""] = /^(.+)-(\d+)(-full)?\.png$/.exec(shot);
    const file = `${name}-${w}${full}.png`;
    const mockup = mockups.map((d) => resolve(d, file)).find(existsSync);
    const width = Number(w);
    const gap = 24;
    const page = await browser.newPage({ viewport: { width: width * 2 + gap * 3, height: 600 }, deviceScaleFactor: 1 });
    const cell = (label, src) => `
      <figure style="margin:0;width:${width}px">
        <figcaption style="font:600 14px/20px system-ui;margin:0 0 8px;color:#0b0c0f">${label}</figcaption>
        ${src ? `<img src="data:image/png;base64,${readFileSync(src).toString("base64")}" style="display:block;width:${width}px;outline:1px solid #d3d6dd">` : `<div style="width:${width}px;height:200px;display:grid;place-items:center;font:14px system-ui;color:#676c78;outline:1px dashed #d3d6dd">no mockup for ${file}</div>`}
      </figure>`;
    await page.setContent(
      `<!doctype html><html><body style="margin:0;padding:${gap}px;background:#f4f5f7;display:flex;gap:${gap}px;align-items:flex-start">
        ${cell(`Mockup: ${mockup ? mockup.slice(root.length + 1).replaceAll("\\", "/") : "none"}`, mockup)}
        ${cell(`App: ${task}/${file}`, resolve(dir, file))}
      </body></html>`,
      { waitUntil: "load" },
    );
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    const out = resolve(dir, `compare-${name}-${w}${full}.png`);
    await page.screenshot({ path: out, fullPage: true });
    await page.close();
    made++;
    console.log(`${file}: ${mockup ? "compared" : "no mockup"} -> ${out}`);
  }
} finally {
  await browser.close();
}
console.log(`${made} compare images in ${dir}`);
