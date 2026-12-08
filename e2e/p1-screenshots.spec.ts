// P1: the frames the demo video depends on, after the polish (case home clock, the landing at 390, "What the AI
// sees", the sealed pack page with "Download the sealed files", the verify verdicts green and red), at 1440 and 390,
// light (and dark for the clock and the landing). Only runs with SHOTS=1:
// `SHOTS=1 npx playwright test e2e/p1-screenshots.spec.ts --project=chromium --workers=1`.
// Real dev Supabase, /api/extract and /api/seal on the India demo case; the verify files come from the pack's own zip.
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, seal, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata", acceptDownloads: true });

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
const HIDE_DEV = "nextjs-portal{display:none!important}";

/** Scrolls so `sel` sits just under the sticky header. */
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - header - 16);
  }, sel);
};

async function shot(page: Page, name: string, { dark = false, widths = [1440, 390], at }: { dark?: boolean; widths?: number[]; at?: (page: Page) => Promise<void> } = {}) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  for (const w of widths) {
    await page.addStyleTag({ content: HIDE_DEV });
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (at) await at(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/p1-${name}-${w}${dark ? "-dark" : ""}.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("P1 frames", async ({ page }) => {
  test.setTimeout(400_000);
  await page.goto("/");
  await shot(page, "landing", { widths: [390, 1440] });
  await shot(page, "landing", { widths: [390], dark: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await shot(page, "ai-sees", { at: under('[aria-labelledby="ai-sees-title"]') });

  await page.goto(`/case/${id}`);
  await expect(page.locator("[data-clock=hero]")).toBeVisible();
  await shot(page, "home-clock");
  await shot(page, "home-clock", { dark: true });

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, 2);
  await extract(page, id);
  await confirmAll(page, id);
  const pack = await seal(page, id);
  await expect(page.getByRole("button", { name: "Download the sealed files" })).toBeVisible();
  // the two downloads with the files list above them: the "Files sealed" heading just under the header
  await shot(page, "pack", {
    at: async (p) => {
      await p.evaluate(() => {
        const h = [...document.querySelectorAll("h3")].find((x) => x.textContent?.startsWith("Files sealed"));
        const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
        if (h) window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - header - 64);
      });
    },
  });
  await shot(page, "pack-top");

  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download the sealed files" }).click()]);
  const zip = await JSZip.loadAsync(readFileSync((await dl.path())!));
  const files = await Promise.all(
    Object.values(zip.files)
      .filter((f) => !f.dir)
      .map(async (f) => ({ name: f.name, mimeType: f.name.endsWith(".png") ? "image/png" : "application/zip", buffer: Buffer.from(await f.async("uint8array")) })),
  );

  await page.goto(`/verify/${pack.public_slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged", { timeout: 20_000 });
  await shot(page, "verify-green", { at: under('[data-testid="verdict"]') });

  const receipt = files.find((f) => f.name.endsWith(".png"))!;
  const edited = Buffer.from(receipt.buffer);
  edited[Math.floor(edited.length / 2)] ^= 0xff;
  await page.getByLabel("Choose files to check").setInputFiles({ name: "receipt-edited.png", mimeType: "image/png", buffer: edited });
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different", { timeout: 20_000 });
  await shot(page, "verify-red", { at: under('[data-testid="verdict"]') });
});
