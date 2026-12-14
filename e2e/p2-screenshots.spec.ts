// P2: the screens P2 changed that the F4 frames don't reach, at 1440 and 390, light and dark. Only runs with SHOTS=1:
// `SHOTS=1 npx playwright test e2e/p2-screenshots.spec.ts --project=chromium --workers=1` (with SHOTS_PREFIX=p2 on
// e2e/f4-screenshots.spec.ts for the Check states). Real dev Supabase, /api/extract and /api/seal on demo cases.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { contrastFailures, smallTargets, textUnderActions } from "./helpers/contrast";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, seal, startDemo, pickMismatchSide } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
// shared with the f4 spec run under SHOTS_PREFIX=p2: one sweep file for every P2 frame
const SWEEP = resolve(OUT, "p2-sweep.json");
const sweep: Record<string, { contrast: string[]; targets: string[]; under?: string[] }> = existsSync(SWEEP) ? JSON.parse(readFileSync(SWEEP, "utf8")) : {};
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

/** Each width and theme; the page from the top, or one element when `el` is given. */
async function shot(page: Page, name: string, el?: Locator) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(500);
      const path = `${OUT}/p2-${scheme === "dark" ? "dark-" : ""}${name}-${w}.png`;
      if (el && !(await el.isVisible())) continue; // shown only from a width up (the landing still: desktop only)
      // the sticky bars in their place, so they never cover the subject
      await page.addStyleTag({ content: "[data-sticky-bar],header.sticky,.sticky{position:static!important}" });
      if (el) await el.screenshot({ path });
      else {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path, fullPage: true });
      }
      sweep[`${scheme === "dark" ? "dark-" : ""}${name}-${w}`] = { contrast: await contrastFailures(page), targets: await smallTargets(page), under: await textUnderActions(page) };
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(SWEEP, JSON.stringify(sweep, null, 2));
}
const beat = (page: Page, id: string) => page.locator(`section[data-beat="${id}"]`);

test("the landing catch (the demo case's receipt and chat, ringed)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  const still = page.locator('section[data-section="catch"] .catch-shot'); // V3: the catch is a product crop
  await expect(still).toBeVisible();
  await shot(page, "landing-still", still);
});

test("the receipt reader's first download, with progress", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // slow enough to see the progress line (a fresh context: the reader is not cached yet)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  // DevTools "Fast 3G" from the start (a throttle changed mid-download releases what Chrome already holds)
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 562.5, downloadThroughput: 188_743, uploadThroughput: 86_400 });
  await startDemo(page, "India");
  const line = page.getByText(/Getting the receipt reader ready/);
  await expect(line).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("progressbar", { name: "Receipt reader download" })).toBeVisible();
  // the size named is the whole first download (models and engine), about 3.4 MB for India
  await expect(line).toContainText(/of 3\.[3-5] MB/);
  await shot(page, "evidence-reader", page.getByRole("list", { name: "Your files" }));
  // the line keeps moving (no long stall at 99%), then "Starting the receipt reader…"
  const list = page.getByRole("list", { name: "Your files" });
  const t0 = Date.now();
  let last = "";
  let since = t0;
  let stall = 0;
  const phases: string[] = [];
  for (;;) {
    const text = (await list.textContent()) ?? "";
    const now = (text.match(/\((\d+)% of/) || [])[1] ?? (/Starting the receipt reader/.test(text) ? "starting" : /Reading/.test(text) ? "reading" : "done");
    if (now !== last) {
      if (last && last !== "starting" && last !== "reading") stall = Math.max(stall, Date.now() - since);
      phases.push(`${now}@${Date.now() - t0}`);
      last = now;
      since = Date.now();
    }
    if (now === "done" || Date.now() - t0 > 120_000) break;
    await page.waitForTimeout(250);
  }
  console.log(`reader phases: ${phases.join(" ")}; longest wait on one percent: ${stall} ms`);
  expect(stall).toBeLessThan(3_000);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await demoFilesReady(page, 2);
});

test("Neither is right: the typed amount is yours", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  const m = beat(page, "mismatch");
  await m.getByRole("radio", { name: "Neither. I'll type the amount" }).check();
  await m.getByRole("textbox", { name: "The amount you paid" }).fill("45000");
  await m.getByRole("button", { name: "Continue" }).click();
  await expect(m).toHaveAttribute("data-state", "done");
  await expect(m.getByText(/which you entered/).first()).toBeVisible();
  await shot(page, "typed-resolved");
  await m.getByRole("button", { name: /^Change / }).click();
  await m.getByRole("button", { name: /^Change which/ }).first().click();
  await expect(m.getByText("What you entered", { exact: true })).toBeVisible();
  await expect(m.getByText(/^You entered ₹45,000\. The chat says ₹50,000\.$/)).toBeVisible();
  await shot(page, "typed-reopened", m);
  // the chat's side chosen instead: the typed value is still the user's own, never "Your receipt said"
  await pickMismatchSide(page, "chat");
  await expect(m).toHaveAttribute("data-state", "done");
  await expect(m.getByText(/Using ₹50,000 from the chat\. You had entered ₹45,000/).first()).toBeVisible();
  await expect(m.getByText(/Your receipt said ₹45,000/)).toHaveCount(0);
  await shot(page, "typed-chat");
});

test("after sealing, a changed story offers the next version", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  await confirmAll(page, id);
  await seal(page, id);
  await page.goto(`/case/${id}/report`);
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  await card.getByRole("button", { name: "Edit", exact: true }).click(); // the folded card opens
  await card.getByRole("button", { name: "Edit What happened" }).click();
  await card.getByRole("textbox", { name: /What happened/ }).fill("It started when a man called me saying he was from the CBI. He said I was under digital arrest. I paid twice.");
  await card.getByRole("button", { name: /^Save/ }).first().click();
  const prompt = page.getByRole("region", { name: "Your report changed after sealing" }).or(page.locator("section[aria-labelledby=seal-title]"));
  await expect(page.getByRole("heading", { name: "Your report changed after sealing" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Seal version 2" })).toBeVisible();
  await shot(page, "report-changed", prompt.first());
  await page.getByRole("link", { name: "Seal version 2" }).click();
  await expect(page.getByText("Version 2", { exact: true }).first()).toBeVisible({ timeout: 90_000 });
  await shot(page, "pack-v2");
});
