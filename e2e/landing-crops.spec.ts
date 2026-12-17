// The landing's product crops (plan-v3 Task 2 step 3, Task 9 step 3; design-direction-v3 §5: every image on the landing
// is a 2x crop of the product, so the landing and the app can't drift). The list is e2e/helpers/landingCrops.ts. Gated
// on CROPS:
// - CROPS=app: the live app against the local server (V3_BASE_URL). One page walks the India sample case (home,
//   evidence, Check, report, then one local seal for the sealed page and the two verify pages) and the Indonesia sample
//   case (its report, no seal). Every crop must name the case a sample case (R1), never a "demo case".
// - CROPS=mock: the first pass, from the petrol mockups (build/mockups-v3/color/c/<page>.html). report-id has no petrol
//   copy, so it opens the base page and gets hourseal-c.css plus class="brand-c". A seal that holds is pressed in petrol
//   (Petrol ruling), so the verify pages' success green is set to petrol before the shot.
// Writes public/landing/<name>.png at device scale 2. After an app run, the landing's <img> width and height follow the
// new sizes (src/t9b.test.ts checks them).
// CROPS_ONLY=<name>,<name> re-shoots only those crops.
// Run: CROPS=app V3_BASE_URL=http://localhost:3100 npx playwright test -c playwright.local.config.ts e2e/landing-crops.spec.ts --workers=1
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { expect, test, type Page } from "@playwright/test";
import { LANDING_CROPS, type AppScreen, type Around, type Clip } from "./helpers/landingCrops";
import { actionBar, answerCheck, cleanupCoreCases, demoFilesReady, extract, readStory, seal, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { edgeCuts, snap } from "./helpers/snap";

const MOCKUPS = "file:///C:/Coding_Projects/ht/slay-hacks-2026/build/mockups-v3/";
const mode = process.env.CROPS as "mock" | "app" | undefined;
test.skip(mode !== "mock" && mode !== "app", "set CROPS=mock or CROPS=app");
test.use({ deviceScaleFactor: 2, timezoneId: "Asia/Kolkata" });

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

if (mode === "mock")
  for (const crop of LANDING_CROPS) {
    if (crop.source !== "mock") continue;
    test(`crop ${crop.name}`, async ({ page }) => {
      mkdirSync(out, { recursive: true });
      const [width, height] = crop.viewport;
      await page.setViewportSize({ width, height });
      await page.goto(MOCKUPS + crop.url);
      const verify = crop.url.includes("verify-");
      await petrol(page, verify);
      // a rectangle below the fold is shot from the full page: the sticky action bar would sit inside it, so it goes
      if (typeof crop.clip !== "string" && crop.clip.y + crop.clip.height > height) await page.addStyleTag({ content: ".actionbar { display: none !important; }" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const path = resolve(out, `${crop.name}.png`);
      if (typeof crop.clip === "string") await page.locator(crop.clip).screenshot({ path });
      else await page.screenshot({ path, clip: crop.clip, fullPage: true });
      // every mock crop is of the petrol variant; a verify crop has no success green left in HourSeal's own drawing
      expect(await page.evaluate(() => document.documentElement.classList.contains("brand-c"))).toBe(true);
      if (verify) await expect(page.locator('[fill="#0a7a47"]')).toHaveCount(0);
    });
  }

/** The page rectangle of `clip`: a fixed one as it is, an Around from the visible elements' boxes (whole CSS px). */
async function rect(page: Page, clip: Clip | Around): Promise<Clip> {
  if (!("around" in clip)) return clip;
  const box = await page.evaluate((sels) => {
    const rs = sels.flatMap((s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect()));
    if (!rs.length) return null;
    return {
      top: Math.min(...rs.map((r) => r.top)) + scrollY,
      left: Math.min(...rs.map((r) => r.left)) + scrollX,
      bottom: Math.max(...rs.map((r) => r.bottom)) + scrollY,
      right: Math.max(...rs.map((r) => r.right)) + scrollX,
    };
  }, clip.around);
  expect(box, `crop anchor ${clip.around.join(", ")}`).not.toBeNull();
  const until = clip.until
    ? await page
        .locator(clip.until)
        .filter({ visible: true })
        .first()
        .evaluate((e) => e.getBoundingClientRect().bottom + scrollY)
    : box!.bottom;
  const [top, right, bottom, left] = typeof clip.pad === "number" ? [clip.pad, clip.pad, clip.pad, clip.pad] : clip.pad;
  const x = Math.round(box!.left - left);
  const y = Math.round(box!.top - top);
  return { x, y, width: Math.round(box!.right + right) - x, height: clip.height ?? Math.round(until + bottom) - y };
}

/** The page at rest: the pointer off it, fonts and images loaded, every finite animation finished. */
async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
  });
  await page.waitForTimeout(400);
}

/** The app walk's state: one page, so the sample cases live in its IndexedDB. */
type Dropped = { name: string; mimeType: string; buffer: Buffer };
const walk: { in?: string; id?: string; extracted: Set<string>; reported: Set<string>; pack?: { slug: string; receipt: Dropped; chat: Dropped } } = {
  extracted: new Set(),
  reported: new Set(),
};

async function sampleCase(page: Page, country: "in" | "id") {
  if (!walk[country]) {
    const id = await startDemo(page, country === "in" ? "India" : "Indonesia");
    await demoFilesReady(page, country === "in" ? 2 : 3);
    walk[country] = id;
  }
  return walk[country]!;
}
/** The case's details extracted (Check needs them); leaves the page on Check. */
async function extracted(page: Page, country: "in" | "id") {
  const id = await sampleCase(page, country);
  if (!walk.extracted.has(id)) {
    await page.goto(`/case/${id}/evidence`);
    await demoFilesReady(page, country === "in" ? 2 : 3);
    await extract(page, id);
    walk.extracted.add(id);
  } else await page.goto(`/case/${id}/review`);
  return id;
}
async function reportOf(page: Page, country: "in" | "id") {
  const id = await sampleCase(page, country);
  if (!walk.reported.has(id)) {
    await extracted(page, country);
    await answerCheck(page);
    await actionBar(page).getByRole("button", { name: "Make my report" }).click();
    await page.waitForURL(new RegExp(`/case/${id}/report$`));
    await readStory(page, country);
    walk.reported.add(id);
  } else await page.goto(`/case/${id}/report`);
  await expect(page.locator("#story.story-read")).toBeVisible({ timeout: 20_000 });
  if (country === "id") await expect(page.getByRole("link", { name: "Download image for IASC" }).first()).toBeVisible({ timeout: 20_000 });
  return id;
}
/** The one local seal: the India sample case's report sealed, and its sealed files downloaded for the verify drops. */
async function sealed(page: Page) {
  if (!walk.pack) {
    const id = await reportOf(page, "in");
    const pack = await seal(page, id);
    await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 60_000 });
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download the sealed files" }).click()]);
    const zip = await JSZip.loadAsync(readFileSync((await dl.path())!));
    const entry = async (name: string, mimeType: string) => ({ name, mimeType, buffer: Buffer.from(await zip.file(name)!.async("uint8array")) });
    walk.pack = { slug: pack.public_slug, receipt: await entry("receipt-1.png", "image/png"), chat: await entry("chat-export-1.zip", "application/zip") };
  } else await page.goto(`/case/${walk.in}/pack`);
  await expect(page.getByTestId("pack-tsa-time")).toBeVisible({ timeout: 30_000 });
}
async function verifyDrop(page: Page, tampered: boolean) {
  await sealed(page);
  const { slug, receipt, chat } = walk.pack!;
  await page.goto(`/verify/${slug}`);
  await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const edited = Buffer.from(receipt.buffer);
  const at = Math.floor(edited.length / 2);
  edited[at] ^= 0xff;
  await page.getByLabel("Choose files to check").setInputFiles([tampered ? { ...receipt, buffer: edited } : receipt, chat]);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", tampered ? "different" : "unchanged", { timeout: 20_000 });
}

async function go(page: Page, screen: AppScreen) {
  if (screen === "in-home") {
    const id = await sampleCase(page, "in");
    await page.goto(`/case/${id}`);
    await expect(page.locator(".dial-c b")).toHaveText(/^\d{1,2}:\d{2}$/);
  } else if (screen === "in-evidence") {
    const id = await sampleCase(page, "in");
    await page.goto(`/case/${id}/evidence`);
    await demoFilesReady(page, 2);
    const ai = page.getByRole("region", { name: "What the AI sees" });
    await ai.scrollIntoViewIfNeeded();
    await expect(ai).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  } else if (screen === "in-check-mismatch") {
    const id = await extracted(page, "in");
    await page.goto(`/case/${id}/review?q=mismatch`);
    await expect(page.locator('main section[data-beat="mismatch"]:visible')).toHaveCount(1);
  } else if (screen === "in-report") await reportOf(page, "in");
  else if (screen === "in-sealed") await sealed(page);
  else if (screen === "in-verify-green") await verifyDrop(page, false);
  else if (screen === "in-verify-red") await verifyDrop(page, true);
  else await reportOf(page, "id");
}

if (mode === "app") {
  test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
  test.describe.configure({ mode: "serial" });
  ownSession();
  test.afterAll(cleanupCoreCases);

  test("app crops: the India sample case (one local seal) and the Indonesia report", async ({ page }) => {
    test.setTimeout(600_000);
    mkdirSync(out, { recursive: true });
    // CROPS_ONLY=a,b re-shoots those crops only (no seal unless one of them needs the sealed case)
    const only = process.env.CROPS_ONLY?.split(",");
    for (const crop of LANDING_CROPS) {
      if (crop.source !== "app" || (only && !only.includes(crop.name))) continue;
      const [width, height] = crop.viewport;
      await page.setViewportSize({ width, height });
      await go(page, crop.screen);
      const at = await rect(page, crop.clip);
      const fixed = !("around" in crop.clip);
      // from the top: a viewport crop is the screen as it opens, and a full-page capture draws the sticky top bar
      // where the page is scrolled to, so it must be at the top, over nothing
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      if (crop.scroll)
        await page
          .locator(crop.scroll)
          .filter({ visible: true })
          .first()
          .evaluate((el) => {
            // the sticky chrome: the top bar, and on a phone the step line under it
            const chrome = Math.max(0, ...[...document.querySelectorAll("header, .mstep")].filter((e) => e.checkVisibility() && getComputedStyle(e).position === "sticky").map((e) => e.getBoundingClientRect().bottom));
            window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - chrome - 16, behavior: "instant" });
          });
      // a crop below the fold is shot from the full page, where the sticky action bar would sit inside it
      const hide = fixed ? null : await page.addStyleTag({ content: ".actionbar { display: none !important; }" });
      await settle(page);
      // a viewport crop is framed as the final frames are (helpers/snap): no line, button or paragraph cut by the top
      // bar or under the action bar
      // (a part of the screen, the catch's, is a fixed place on the page: moving the page would move it in its frame)
      if (fixed && at.x === 0 && at.y === 0 && at.width === width && at.height === height) {
        await snap(page);
        await settle(page);
        expect.soft(await edgeCuts(page), `${crop.name}: cut by a bar`).toEqual([]);
      }
      // R1: the app says "sample case", never "demo case", wherever a crop can see
      expect(await page.locator("body").innerText(), `${crop.name}: R1 wording`).not.toMatch(/demo case/i);
      await page.screenshot({ path: resolve(out, `${crop.name}.png`), clip: at, fullPage: !fixed });
      await hide?.evaluate((el) => (el as Element).remove());
    }
  });
}
