// The landing's product crops (plan-v3 Task 2 step 3; design-direction-v3 §5: every image on the landing is a 2x crop
// of the product, so the landing and the app can't drift). Gated on CROPS:
// - CROPS=mock: the petrol mockups (build/mockups-v3/color/c/<page>.html). report-id has no petrol copy, so it opens
//   the base page and gets hourseal-c.css plus class="brand-c". A seal that holds is pressed in petrol (Petrol ruling),
//   so the verify pages' success green is set to petrol before the shot.
// - CROPS=app: the live app (Task 9 adds its entries, against the local server).
// Writes public/landing/<name>.png at device scale 2.
// Run: CROPS=mock npx playwright test -c playwright.local.config.ts e2e/landing-crops.spec.ts --workers=1
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

type Clip = { x: number; y: number; width: number; height: number };
export type LandingCrop = {
  name: string;
  source: "mock" | "app";
  /** mock: a path under build/mockups-v3/ (file URL); app: a path on the base URL */
  url: string;
  viewport: [number, number];
  /** a selector (the element's own box) or a page rectangle in CSS px */
  clip: string | Clip;
};

const MOCKUPS = "file:///C:/Coding_Projects/ht/slay-hacks-2026/build/mockups-v3/";
const PHONE: Clip = { x: 0, y: 0, width: 390, height: 844 };
// the rectangles are measured on the 1440 mockups: the app column starts at x 312 (48 + 200 rail + 64), 704 wide
export const LANDING_CROPS: LandingCrop[] = [
  { name: "hero-case-home", source: "mock", url: "color/c/case-home.html", viewport: [1440, 880], clip: { x: 0, y: 0, width: 1440, height: 880 } },
  { name: "phone-case-home", source: "mock", url: "color/c/case-home.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-evidence", source: "mock", url: "color/c/evidence.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-check-mismatch", source: "mock", url: "color/c/check-mismatch.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-report-in", source: "mock", url: "color/c/report-in.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-sealed", source: "mock", url: "color/c/sealed.html", viewport: [390, 844], clip: PHONE },
  // the check column and the case file, under the top bar
  { name: "catch-check", source: "mock", url: "color/c/check-mismatch.html", viewport: [1440, 900], clip: { x: 272, y: 64, width: 1168, height: 720 } },
  // "What the AI sees" (#ai), 32 px around it
  { name: "ai-sees", source: "mock", url: "color/c/evidence.html", viewport: [1440, 900], clip: { x: 280, y: 894, width: 768, height: 780 } },
  // the cybercrime.gov.in answers (#portal), 40 px around it
  { name: "report-portal", source: "mock", url: "color/c/report-in.html", viewport: [1440, 900], clip: { x: 272, y: 827, width: 784, height: 760 } },
  // the IASC answers: the form tabs and the first form steps, the portal crop's size so the country tabs don't jump
  { name: "report-iasc", source: "mock", url: "report-id.html", viewport: [1440, 900], clip: { x: 272, y: 312, width: 784, height: 760 } },
  // the sealed record and the verdict, 32 px around the record
  { name: "verify-green", source: "mock", url: "color/c/verify-green.html", viewport: [1440, 900], clip: { x: 240, y: 255, width: 960, height: 603 } },
  { name: "verify-red", source: "mock", url: "color/c/verify-red.html", viewport: [1440, 900], clip: { x: 240, y: 255, width: 960, height: 631 } },
];

const mode = process.env.CROPS as "mock" | "app" | undefined;
test.skip(mode !== "mock" && mode !== "app", "set CROPS=mock or CROPS=app");
test.use({ deviceScaleFactor: 2 });

const out = resolve(__dirname, "../public/landing");

/**
 * The mockup as the petrol variant renders it. On the verify pages a holding seal is pressed in petrol; elsewhere the
 * green stays, since there it is only the depicted receipt's "Payment successful".
 */
async function petrol(page: Page, sealInPetrol: boolean) {
  await page.evaluate(async (sealInPetrol) => {
    const html = document.documentElement;
    if (!html.classList.contains("brand-c")) {
      html.classList.add("brand-c");
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL("color/hourseal-c.css", document.baseURI).href;
      const loaded = new Promise((r, j) => {
        link.onload = r;
        link.onerror = j;
      });
      document.head.append(link);
      await loaded;
    }
    if (!sealInPetrol) return;
    const style = document.createElement("style");
    style.textContent = "html.brand-c { --green: #0c5563; }";
    document.head.append(style);
    for (const el of document.querySelectorAll('[fill="#0a7a47"]')) el.setAttribute("fill", "#0c5563");
  }, sealInPetrol);
}

for (const crop of LANDING_CROPS.filter((c) => c.source === mode)) {
  test(`crop ${crop.name}`, async ({ page }) => {
    mkdirSync(out, { recursive: true });
    const [width, height] = crop.viewport;
    await page.setViewportSize({ width, height });
    await page.goto(crop.source === "mock" ? MOCKUPS + crop.url : crop.url);
    const verify = crop.url.includes("verify-");
    if (crop.source === "mock") await petrol(page, verify);
    // a rectangle below the fold is shot from the full page: the sticky action bar would sit inside it, so it goes
    if (typeof crop.clip !== "string" && crop.clip.y + crop.clip.height > height) await page.addStyleTag({ content: ".actionbar { display: none !important; }" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const path = resolve(out, `${crop.name}.png`);
    if (typeof crop.clip === "string") await page.locator(crop.clip).screenshot({ path });
    else await page.screenshot({ path, clip: crop.clip, fullPage: true });
    // every mock crop is of the petrol variant; a verify crop has no success green left in HourSeal's own drawing
    if (crop.source === "mock") expect(await page.evaluate(() => document.documentElement.classList.contains("brand-c"))).toBe(true);
    if (crop.source === "mock" && verify) await expect(page.locator('[fill="#0a7a47"]')).toHaveCount(0);
  });
}
