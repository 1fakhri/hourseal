// F4: the Check screen in every state (mismatch, mismatch resolved, numbers, suspects, rules fallback, all done,
// dark) and the report's story card, at 1440 and 390, with each page's height recorded. Only runs with SHOTS=1:
// `SHOTS=1 npx playwright test e2e/f4-screenshots.spec.ts --project=chromium --workers=1`.
// SHOTS_PREFIX=p2 names the files p2-* and captures each state in dark too (P2: every changed screen, both themes).
// Real dev Supabase and /api/extract on the demo case; the rules fallback is staged by labelling the real response
// as the rules provider's (what the app shows when the AI is unavailable).
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { contrastFailures, smallTargets, textUnderActions } from "./helpers/contrast";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { answerCheck, cleanupCoreCases, demoFilesReady, extract, startDemo, pickMismatchSide } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const PREFIX = process.env.SHOTS_PREFIX || "f4";
const BOTH = PREFIX !== "f4";
const HEIGHTS = resolve(__dirname, `../test-results/${PREFIX}-heights.json`);
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const heights: Record<string, number> = existsSync(HEIGHTS) ? JSON.parse(readFileSync(HEIGHTS, "utf8")) : {};
// with a prefix, each frame is also swept: contrast (AA) and 48 px targets
const SWEEP = resolve(OUT, `${PREFIX}-sweep.json`);
const sweep: Record<string, { contrast: string[]; targets: string[]; under?: string[] }> = BOTH && existsSync(SWEEP) ? JSON.parse(readFileSync(SWEEP, "utf8")) : {};
async function shot(page: Page, name: string) {
  for (const scheme of BOTH && !name.startsWith("dark-") ? (["light", "dark"] as const) : ([null] as const)) {
    if (scheme) await page.emulateMedia({ colorScheme: scheme });
    const tag = scheme === "dark" ? `dark-${name}` : name;
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);
      // a full-page capture: the page from the top, the sticky action bar in its place at the end
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.addStyleTag({ content: "[data-sticky-bar],header.sticky,.sticky{position:static!important}" });
      heights[`${tag}-${w}`] = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.screenshot({ path: `${OUT}/${PREFIX}-${tag}-${w}.png`, fullPage: true });
      if (BOTH) sweep[`${tag}-${w}`] = { contrast: await contrastFailures(page), targets: await smallTargets(page), under: await textUnderActions(page) };
    }
  }
  if (BOTH) await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(HEIGHTS, JSON.stringify(heights, null, 2));
  if (BOTH) writeFileSync(SWEEP, JSON.stringify(sweep, null, 2));
}
const beat = (page: Page, id: string) => page.locator(`section[data-beat="${id}"]`);

test("India demo: every Check state and the report's story card", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const provider = await extract(page, id);
  await expect(beat(page, "mismatch")).toHaveAttribute("data-state", "open");
  await shot(page, "mismatch");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "dark-mismatch");
  await page.emulateMedia({ colorScheme: "light" });

  // beat 1 resolved: one line in one colour, beat 2 opens
  while (await page.locator("[data-mismatch]").count()) {
    const n = await page.locator("[data-mismatch]").count();
    await pickMismatchSide(page, "receipt");
    await expect(page.locator("[data-mismatch]")).toHaveCount(n - 1);
  }
  await expect(beat(page, "mismatch")).toHaveAttribute("data-state", "done");
  await shot(page, "mismatch-resolved");

  // "See source" on a phone: the sheet
  await page.setViewportSize({ width: 390, height: 844 });
  await beat(page, "numbers").locator("[data-source-row]").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${PREFIX}-source-sheet-390.png` });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });

  await beat(page, "numbers").getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(beat(page, "suspects")).toHaveAttribute("data-state", "open");
  await shot(page, "suspects");

  // the case number: Not the scammer's; any other Check this: Scammer's; the rest as a group
  const ask = page.locator('[data-suspect][data-choice="none"]').filter({ hasText: "Check this" });
  while (await ask.count()) {
    const row = ask.first();
    const key = await row.getAttribute("data-suspect");
    const caseLike = (await row.getByText("This may be a case number").count()) > 0;
    await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
    await expect(page.locator(`[data-suspect="${key}"]`)).not.toHaveAttribute("data-choice", "none");
  }
  await shot(page, "suspects-answered");
  await beat(page, "suspects").getByRole("button", { name: "Change one" }).click();
  await shot(page, "suspects-change-one");
  // while changing, the group answer also ends the change; "Done" shows only once nothing is left (UI gate 2, m13)
  const confirm = beat(page, "suspects").getByRole("button", { name: "Yes, these are the scammer's" }).filter({ visible: true });
  if (await confirm.count()) await confirm.first().click();
  else await beat(page, "suspects").getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Everything's right: make my report" })).toBeEnabled();
  await shot(page, "all-done");

  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "dark-all-done");
  await page.emulateMedia({ colorScheme: "light" });

  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  await expect(card).toBeVisible();
  // the AI's story card needs the AI: with the rules fallback (a run kept off the AI quota) the Check frames are it;
  // the rules story card has its own test below
  if (provider === "rules") return;
  await shot(page, "report");
  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: `${OUT}/${PREFIX}-report-story-card-1440.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await card.screenshot({ path: `${OUT}/${PREFIX}-report-story-card-390.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  // the folded story opens with "Show all" (a missing button fails the run, not a silent skip)
  await card.getByRole("button", { name: "Show all" }).first().click();
  await card.screenshot({ path: `${OUT}/${PREFIX}-report-story-open-1440.png` });
  await card.getByRole("button", { name: "I've read it" }).click();
  await expect(card.getByText("Needs you")).toHaveCount(0);
  await shot(page, "report-read");
});

test("India demo: the rules fallback (AI unavailable)", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await page.route("**/api/extract", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.provider = "rules";
    body.droppedFields = ["payeeName"];
    await route.fulfill({ response: res, json: body });
  });
  await extract(page, id);
  await page.unroute("**/api/extract");
  await shot(page, "rules");
  while (await page.locator("[data-mismatch]").count()) {
    const n = await page.locator("[data-mismatch]").count();
    await pickMismatchSide(page, "receipt");
    await expect(page.locator("[data-mismatch]")).toHaveCount(n - 1);
  }
  await shot(page, "rules-numbers");
  await answerCheck(page);
  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  await expect(card.getByRole("button", { name: "Save my story" })).toBeVisible();
  await card.screenshot({ path: `${OUT}/${PREFIX}-report-rules-story-1440.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await card.screenshot({ path: `${OUT}/${PREFIX}-report-rules-story-390.png` });
  // the story is never required: leave it out, and sealing is open
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("button", { name: "Seal my evidence pack" })).toBeEnabled();
  await card.getByRole("button", { name: "Leave the story out for now" }).click();
  const read = card.getByRole("button", { name: "I've read the chronology" });
  if (await read.count()) await read.click();
  await expect(card.getByText("Needs you")).toHaveCount(0);
  await card.screenshot({ path: `${OUT}/${PREFIX}-report-rules-leftout-1440.png` });
  await expect(page.getByRole("button", { name: "Copy the letter" })).toBeEnabled();
  const letter = (await page.getByRole("region", { name: /Complaint letter/ }).textContent()) ?? "";
  expect(letter).not.toContain("What happened:");
});

test("India demo: two mismatches, one at a time (1 of 2)", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  // staged: the AI dates the payment 45 minutes after the receipt's time, so the time disagrees too
  await page.route("**/api/extract", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    for (const p of body.payments as Array<{ at?: string }>) p.at = new Date(Date.now() + 45 * 60_000).toISOString();
    await route.fulfill({ response: res, json: body });
  });
  await extract(page, id);
  await page.unroute("**/api/extract");
  await expect(beat(page, "mismatch").getByText("1 of 2")).toBeVisible();
  await shot(page, "mismatch-multi");
  await pickMismatchSide(page, "receipt");
  await expect(beat(page, "mismatch").getByText("2 of 2")).toBeVisible();
  await shot(page, "mismatch-multi-2");
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  test("Indonesia demo: every Check state", async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const id = await startDemo(page, "Indonesia");
    await demoFilesReady(page, 3);
    await extract(page, id);
    while (await page.locator("[data-mismatch]").count()) {
      const n = await page.locator("[data-mismatch]").count();
      await shot(page, `id-mismatch-${n}`);
      await pickMismatchSide(page, "receipt");
      await expect(page.locator("[data-mismatch]")).toHaveCount(n - 1);
    }
    await shot(page, "id-numbers");
    await beat(page, "numbers").getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
    await expect(beat(page, "suspects")).toHaveAttribute("data-state", "open");
    await shot(page, "id-suspects");
    await answerCheck(page);
    await shot(page, "id-all-done");
  });
});
