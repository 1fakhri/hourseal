// Builds the demo evidence in public/demo/ (all data fake, labelled DEMO DATA):
//  - in-chat.zip: the Indian fixture chat as a WhatsApp Android export ("WhatsApp Chat with Rohan Verma.txt")
//  - id-chat.zip: the Indonesian fixture chat ("Chat WhatsApp dengan CS Bank Nusantara.txt")
//  - id-receipt-2.png: the second Indonesian transfer (BCA 0231847562, PT Verifikasi Aman, Rp 1.500.000),
//    rendered in the same style as id-receipt-1.png (scripts/make-demo-receipt.mjs) with headless Chromium
//  - README.txt
// The zips are deterministic (fixed entry dates), so their SHA-256 is stable across rebuilds.
// Run: node scripts/make-demo-files.mjs
import { chromium } from "@playwright/test";
import JSZip from "jszip";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "demo");
const fixtures = join(root, "src", "lib", "chat", "__fixtures__");
mkdirSync(out, { recursive: true });

async function zipChat(fixture, entryName, zipName, date) {
  const zip = new JSZip();
  zip.file(entryName, readFileSync(join(fixtures, fixture)), { date, binary: true });
  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 }, platform: "UNIX" });
  writeFileSync(join(out, zipName), buf);
}

await zipChat("android-in.txt", "WhatsApp Chat with Rohan Verma.txt", "in-chat.zip", new Date("2026-11-21T04:00:00Z"));
await zipChat("android-id.txt", "Chat WhatsApp dengan CS Bank Nusantara.txt", "id-chat.zip", new Date("2026-11-21T01:20:00Z"));

// Same CSS as id-receipt-1 (scripts/make-demo-receipt.mjs).
const base = `
body{margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#111}
.c{width:720px;padding:48px 44px;position:relative;box-sizing:border-box}
.demo{position:absolute;right:16px;bottom:12px;font-size:15px;color:#9a9a9a;letter-spacing:1px}
.row{display:flex;justify-content:space-between;padding:14px 0;border-bottom:1px solid #e6e6e6;font-size:26px}
.row b{font-weight:600}.k{color:#555}
`;
const indo2 = `<style>${base}
.h{font-size:30px;font-weight:700;color:#0a4da2;margin-bottom:6px}
.ok{font-size:36px;font-weight:700;margin:18px 0 6px}.amt{font-size:64px;font-weight:700;margin:12px 0 28px}
</style><div class="c">
<div class="h">BCA m-transfer</div>
<div class="ok">Transfer Berhasil</div>
<div class="amt">Rp 1.500.000</div>
<div class="row"><span class="k">Ke</span><b>PT Verifikasi Aman</b></div>
<div class="row"><span class="k">Bank tujuan</span><b>BCA</b></div>
<div class="row"><span class="k">No. rekening</span><b>0231847562</b></div>
<div class="row"><span class="k">No. referensi</span><b>20261120215604217</b></div>
<div class="row"><span class="k">Waktu</span><b>20/11/2026 21:56:04 WIB</b></div>
<div class="row"><span class="k">Dari</span><b>Dewi Lestari</b></div>
<div class="row"><span class="k">Bank</span><b>BCA rek. XXXXXX7764</b></div>
<div class="demo">DEMO DATA</div></div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 720, height: 1000 } });
await page.setContent(`<!doctype html><meta charset=utf-8>${indo2}`);
await page.locator(".c").screenshot({ path: join(out, "id-receipt-2.png") });
await browser.close();

writeFileSync(
  join(out, "README.txt"),
  [
    "Demo data — staged conversations and synthetic receipts; not real people.",
    "",
    "Every name, phone number, UPI ID, bank account and reference number in these files is made up.",
    "in-chat.zip + in-receipt.png: an Indian 'digital arrest' scam (1930 / cybercrime.gov.in).",
    "id-chat.zip + id-receipt-1.png + id-receipt-2.png: an Indonesian fake bank customer-service scam with two transfers to two accounts (IASC).",
    "",
  ].join("\n"),
);
console.log("demo files written to", out);
