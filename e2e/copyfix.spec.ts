// Copy fix wave (the v2 video's App findings 1-4), at 1280x720 and 390x844, against the local server (the rules fill
// the case: its AI key is not a working one). NO seal: /api/seal is answered by the test, never sent on.
// 1. Check: the pen's red note states the gap only ("One rupee apart."); "Which did you pay?" is asked once, by the heading.
// 2. Verify: the authority's line ends with a full stop before "See its certificate", never run on.
// 3. Sealed: "If you haven't yet, call 1930 now."; once "I've called 1930" is recorded the page says so and gives the next step.
// 4. Evidence: the AI note says only the labelled text is sent, and what Gemini's free plan means for that text.
// SHOTS_DIR=<folder> saves a screenshot of each screen checked.
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, localCase, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, startDemo } from "./helpers/coreLoop";
import { SAMPLE_VERIFY_ID } from "../src/lib/sample";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const SHOTS = process.env.SHOTS_DIR;
const RED = "rgb(209, 41, 26)";
const SIZES = [
  { w: 1280, h: 720 },
  { w: 390, h: 844 },
] as const;

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
  });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

for (const { w, h } of SIZES) {
  test(`${w}: Evidence's AI note, Check's pen note, and the sealed page's call line`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: w, height: h });
    const id = await startDemo(page, "India");
    await demoFilesReady(page, 2);

    // 4. Evidence: what is sent, then what the free plan means for it
    const note = page.locator("section.ai-sees .ai-note");
    await expect(note).toContainText(
      'Only the text under "Sent to the AI" goes to the AI, Google Gemini, with labels in place of your account, card and phone numbers, IDs and the names we recognise. We use Gemini\'s free plan, so Google may use that labelled text to improve its products; it never gets the real values behind the labels.',
    );
    await expect(note).not.toContainText("so Google may use the text we send");
    // what is sent comes first, before what the labels leave as is
    await expect(note).toHaveText(/^Only the text under "Sent to the AI"/);
    await note.scrollIntoViewIfNeeded();
    await shot(page, `evidence-ai-note-${w}`);

    // 1. Check: the red note says the gap; the question is asked once
    await extract(page, id);
    const q = page.locator('section[data-beat="mismatch"]:visible');
    await expect(q).toHaveCount(1);
    const pen = q.locator(".pen-note");
    await expect(pen).toHaveText("One rupee apart.");
    expect(await pen.evaluate((el) => getComputedStyle(el).color)).toBe(RED);
    await expect(q.getByRole("heading", { level: 2, name: "Which did you pay?" })).toBeVisible();
    const asked = await q.evaluate((el) => (el as HTMLElement).innerText.split("Which did you pay?").length - 1);
    expect(asked, '"Which did you pay?" on screen once').toBe(1);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("₹49,999");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("₹50,000");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await shot(page, `check-mismatch-${w}`);

    // 3. Sealed: the call line, then the recorded call
    await confirmAll(page, id);
    await page.route("**/api/seal", async (route) => {
      // made up here: the request never reaches the server, so nothing is timestamped
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ slug: "e2e-mocked-seal", tsa: "Test TSA", tsaTime: new Date().toISOString(), tsr: "", version: 1, packId: "00000000-0000-4000-8000-0000000000f2" }),
      });
    });
    // in the action bar on a desktop, in the page at 390
    await page.getByRole("button", { name: "Seal my evidence pack" }).filter({ visible: true }).first().click();
    await page.waitForURL(new RegExp(`/case/${id}/pack$`));
    const h1 = page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." });
    await expect(h1).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Now call 1930.")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await shot(page, `sealed-call-${w}`);
    await page.getByRole("main").getByRole("button", { name: "I've called 1930" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed", exact: true })).toBeVisible();
    await expect(page.locator(".sealed .app-lead")).toHaveText(
      "You've called 1930. Now send the letter to your bank and register on cybercrime.gov.in, with this PDF attached.",
    );
    expect((await localCase(page, id))?.calledAt).toBeTruthy();
    await shot(page, `sealed-called-${w}`);
    await page.unroute("**/api/seal");
  });
}

test.describe("verify", () => {
  test.use({ baseURL: process.env.SAMPLE_BASE_URL ?? process.env.V3_BASE_URL ?? "http://localhost:3000" });
  for (const { w, h } of SIZES) {
    test(`${w}: the authority's line ends before "See its certificate"`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
      await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
      await expect(page.getByTestId("tsa-name")).toHaveText(/^\S.*, an independent timestamp authority\.$/);
      const dd = page.getByTestId("tsa-name").locator("xpath=..");
      expect(await dd.evaluate((el) => (el as HTMLElement).innerText.replace(/\s+/g, " ").trim())).toMatch(/, an independent timestamp authority\. See its certificate$/);
      await page.getByTestId("tsa-name").scrollIntoViewIfNeeded();
      await shot(page, `verify-authority-${w}`);
    });
  }
});
