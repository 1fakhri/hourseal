// Renders two synthetic payment receipts (all data fake) into public/demo/ using headless Chromium.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "demo");
mkdirSync(out, { recursive: true });

const base = `
body{margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#111}
.c{width:720px;padding:48px 44px;position:relative;box-sizing:border-box}
.demo{position:absolute;right:16px;bottom:12px;font-size:15px;color:#9a9a9a;letter-spacing:1px}
.row{display:flex;justify-content:space-between;padding:14px 0;border-bottom:1px solid #e6e6e6;font-size:26px}
.row b{font-weight:600}.k{color:#555}
`;

const india = `<style>${base}
.ok{text-align:center;font-size:34px;font-weight:700;color:#1b8a3a;margin:12px 0 8px}
.amt{text-align:center;font-size:84px;font-weight:700;margin:12px 0 30px}
.to{text-align:center;font-size:28px;margin-bottom:8px}.up{text-align:center;font-size:24px;color:#555;margin-bottom:34px}
</style><div class="c">
<div class="ok">Payment successful</div>
<div class="amt">₹49,999.00</div>
<div class="to">Paid to Rohan Verma</div>
<div class="up">UPI ID: secure.helpdesk.mh@okaxis</div>
<div class="row"><span class="k">From</span><b>Meera Iyer</b></div>
<div class="row"><span class="k">Bank</span><b>Kotak Mahindra Bank a/c XXXX4821</b></div>
<div class="row"><span class="k">UPI transaction ID</span><b>418297365012</b></div>
<div class="row"><span class="k">UTR</span><b>418297365012</b></div>
<div class="row"><span class="k">Date and time</span><b>20 Nov 2026, 9:41 PM</b></div>
<div class="demo">DEMO DATA</div></div>`;

const indo = `<style>${base}
.h{font-size:30px;font-weight:700;color:#0a4da2;margin-bottom:6px}
.ok{font-size:36px;font-weight:700;margin:18px 0 6px}.amt{font-size:64px;font-weight:700;margin:12px 0 28px}
</style><div class="c">
<div class="h">BCA m-transfer</div>
<div class="ok">Transfer Berhasil</div>
<div class="amt">Rp 2.500.000</div>
<div class="row"><span class="k">Ke</span><b>PT Layanan Nasabah</b></div>
<div class="row"><span class="k">Bank tujuan</span><b>BRI</b></div>
<div class="row"><span class="k">No. rekening</span><b>7712 0098 341</b></div>
<div class="row"><span class="k">No. referensi</span><b>20261120214135881</b></div>
<div class="row"><span class="k">Waktu</span><b>20/11/2026 21:41:35 WIB</b></div>
<div class="demo">DEMO DATA</div></div>`;

const browser = await chromium.launch();
for (const [name, html] of [["in-receipt", india], ["id-receipt-1", indo]]) {
  const page = await browser.newPage({ viewport: { width: 720, height: 800 } });
  await page.setContent(`<!doctype html><meta charset=utf-8>${html}`);
  await page.locator(".c").screenshot({ path: join(out, `${name}.png`) });
  await page.close();
}
await browser.close();
