// Mock judging round 3, the product findings (judging/round-3/summary.md fixes 2, 4, 5 and 6), on the production build
// with the rules filling the case (the local server has no working AI key). At 1280x720 and 390x844:
// - the report's story and chronology show a personal ID (the India sample's "Your Aadhaar 4821 XXXX 9034") by its
//   last 4 digits only, on screen and in the letters and forms the report copies;
// - /favicon.ico is served (it was the only console error);
// - after "Yes, these are the scammer's", the rows still open are said by count and name, and the first is in view;
// - /demo "Start this case" says what it is doing while the case opens.
// SHOTS_DIR=<folder> saves a screenshot of every screen checked.
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession, shareSession, trackCase, UUID_RE } from "./helpers/cases";
import { actionBar, checkPage, cleanupCoreCases, demoFilesReady, extract, pickMismatchSide, readStory, startDemo } from "./helpers/coreLoop";

const SHOTS = process.env.SHOTS_DIR;
const SIZES = [
  { w: 1280, h: 720 },
  { w: 390, h: 844 },
] as const;

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

test("the favicon is served, and the landing page logs no error", async ({ page, request }) => {
  const res = await request.get("/favicon.ico");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toMatch(/image\/(x-icon|vnd\.microsoft\.icon)/);
  const errors: string[] = [];
  const missing: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("response", (r) => r.status() === 404 && missing.push(r.url()));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // the browser asks for /favicon.ico on its own: it is fetched with a 200 like any other request
  await page.goto("/favicon.ico");
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe("on a demo case", () => {
  test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
  ownSession();
  test.afterAll(cleanupCoreCases);
  test.use({ timezoneId: "Asia/Kolkata" });

  for (const { w, h } of SIZES) {
    test(`${w}: Start says what it is doing while the case opens`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: w, height: h });
      await shareSession(page);
      await page.goto("/demo");
      // hold the server's answer a moment so the wait can be seen
      await page.route("**/api/demo-case", async (route) => {
        await new Promise((r) => setTimeout(r, 2500));
        await route.continue();
      });
      const button = page.getByRole("button", { name: /in India,/ });
      await expect(button).toBeEnabled({ timeout: 20_000 });
      await button.click();
      const progress = page.locator("[data-progress]");
      await expect(progress).toHaveText("Making your sample case. This takes up to 10 seconds.");
      await expect(progress).toBeInViewport();
      await shot(page, `demo-start-${w}`);
      await page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 60_000 });
      trackCase(page.url().match(UUID_RE)![0]);
    });

    test(`${w}: the bulk answer says what is left; the report's story masks the Aadhaar`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize({ width: w, height: h });
      await startDemo(page, "India");
      await demoFilesReady(page, 2);
      await extract(page, page.url().match(/case\/([0-9a-f-]{36})/)![1]);
      const id = page.url().match(/case\/([0-9a-f-]{36})/)![1];

      // to "Who did you pay?"
      for (let i = 0; i < 10; i++) {
        const beat = await checkPage(page);
        if (beat === "mismatch") await pickMismatchSide(page, "receipt");
        else if (beat === "numbers") {
          await actionBar(page).getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
          await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveCount(0);
        } else break;
      }
      expect(await checkPage(page)).toBe("suspects");
      const who = page.locator('section[data-beat="suspects"]:visible');
      await page.evaluate(() => document.fonts.ready);

      // the bulk answer: the open rows are named under the list, the first one is in view with its choice focused
      await who.getByRole("button", { name: "Yes, these are the scammer's" }).click();
      const open = who.locator('[data-suspect][data-choice="none"]');
      const n = await open.count();
      expect(n, "the sample leaves rows the bulk answer cannot answer").toBeGreaterThan(0);
      // said at the top of the first row left (where the page brings the user), and to a screen reader
      const status = who.locator("[data-left]");
      await expect(status).toHaveCount(1);
      await expect(open.first().locator("[data-left]")).toContainText(`${n} left to answer`);
      await expect(who.getByRole("status")).toContainText(`${n} left to answer`);
      await expect(open.first()).toBeInViewport();
      await expect(status).toBeInViewport();
      await expect.poll(() => open.first().evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.waitForTimeout(800); // the smooth scroll settles
      await shot(page, `who-left-${w}`);

      // answer the rest: a possible case number is not the scammer's
      for (let k = 0; k < 10 && (await open.count()); k++) {
        const row = open.first();
        const key = await row.getAttribute("data-suspect");
        const caseLike = (await row.getByText("This may be a case number").count()) > 0;
        await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
        await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`)).toHaveCount(0);
      }
      await expect(status).toHaveCount(0);
      await expect(who.getByText(/left to answer/)).toHaveCount(0);

      // the report: the story card, opened in full; the letters and forms on every tab
      await actionBar(page).getByRole("button", { name: "Make my report" }).click();
      await page.waitForURL(new RegExp(`/case/${id}/report$`));
      const card = page.getByRole("region", { name: "Read this before it goes in your report" });
      await expect(card).toBeVisible();
      const all = card.getByRole("button", { name: "Show all" });
      for (let k = 0; k < (await all.count()); k++) await all.nth(k).click();
      const storyText = await card.innerText();
      expect(storyText).toContain("XXXX XXXX 9034");
      expect(storyText).not.toMatch(/4821\s*XXXX/);
      await card.getByText("XXXX XXXX 9034").first().scrollIntoViewIfNeeded();
      await shot(page, `report-story-${w}`);
      await readStory(page, "in");

      // everything the report shows or copies (every tab's panel, read from the DOM, hidden ones too)
      const report = await page.locator("main:visible").evaluate((m) => m.textContent ?? "");
      expect(report).toContain("XXXX XXXX 9034");
      expect(report).not.toMatch(/4821\s*XXXX\s*9034/);
      // the scammer's details stay in full
      expect(report).toContain("rbi.safecustody@oksbi");
    });
  }
});
