// Taste-7 ruling 1 and taste-8 rulings 1 and 2: from 1080 px every in-case screen is 8 columns of content beside a
// 4-column rail (the receipt's ringed row, the chat line that names it, the seal building ring by ring), so no screen
// leaves the right of the page empty. At 1440 x 900 the rail is on screen on case home, evidence, check, report and
// seal, and it fills the right 35% of the viewport; on Check it holds only the seal; under 1080 px it is gone; on a
// short laptop screen it scrolls with the page. Runs the real extraction and seal (rate limited per session):
// --workers=1.
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, seal, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata", viewport: { width: 1440, height: 900 } });

/** The right 35% of a 1440 px viewport (x from 936) holds the rail: it starts inside it and spans most of it. */
async function railFillsTheRight(page: Page, screen: string) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const rail = page.getByTestId("evidence-rail");
  await expect(rail, `${screen}: the rail`).toBeVisible();
  const box = (await rail.boundingBox())!;
  const vw = page.viewportSize()!.width;
  const edge = vw * 0.65;
  // the rail sits in the right 35% (it may start a gutter before it), reaches the content's right edge, and is on
  // screen with something in it (more than a strip)
  expect(box.x + box.width, `${screen}: rail right edge`).toBeGreaterThan(edge + 0.5 * (vw - edge));
  expect(Math.min(box.x + box.width, vw) - Math.max(box.x, edge), `${screen}: rail width inside the right 35%`).toBeGreaterThan(0.6 * (vw - edge) - 60);
  expect(box.y, `${screen}: rail top on screen`).toBeLessThan(900 - 120);
  expect(box.height, `${screen}: rail height`).toBeGreaterThan(120);
  // and the content beside it never runs under it
  const main = page.locator(".case-main").first();
  const m = (await main.boundingBox())!;
  expect(m.x + m.width, `${screen}: content stays left of the rail`).toBeLessThanOrEqual(box.x + 1);
}

test("every in-case screen at 1440 x 900 has the rail on the right; under 1080 px it is gone", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await railFillsTheRight(page, "evidence");
  // the receipt crop is there from the evidence step on
  await expect(page.getByTestId("evidence-rail").locator("figure").first()).toBeVisible();

  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await railFillsTheRight(page, "case home");

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, 2);
  await extract(page, id);
  await railFillsTheRight(page, "check");
  // Check: the seal only, building (one ring: the evidence step is done), never the receipt or the chat again
  const rail = page.getByTestId("evidence-rail");
  await expect(rail.locator("figure")).toHaveCount(0);
  await expect(rail.locator('[data-rail-seal="open"] svg[data-rings="1"]')).toBeVisible();
  await expect(rail).toContainText("Seal: 1 of 3 steps done");

  await confirmAll(page, id);
  await railFillsTheRight(page, "report");
  // the receipt's row and the chat line naming its amount (₹50,000 against the receipt's ₹49,999.00: within 1 %)
  await expect(rail.locator("figure")).toHaveCount(2);
  await expect(rail.locator("mark.pen-mark")).toHaveText("₹50,000");
  await expect(rail).toContainText("Seal: 2 of 3 steps done");
  // a short laptop screen: the rail scrolls with the page (R4 review M2)
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator(".case-rail-in:visible")).toHaveCSS("position", "static");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".case-rail-in:visible")).toHaveCSS("position", "sticky");

  await seal(page, id);
  await railFillsTheRight(page, "seal");
  // sealed: the rosette is the rail's hero, with the timestamp line under it (taste-7 ruling 2)
  await expect(page.getByTestId("evidence-rail").locator(".rail-seal-hero")).toBeVisible();
  await expect(page.locator(".stack-seal:visible")).toHaveCount(0);

  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("evidence-rail")).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("evidence-rail")).toBeHidden();
  await expect(page.locator(".stack-seal:visible")).toHaveCount(1);
});

test("Indonesia: the rail's chat line is the one naming the receipt's amount, never the other transfer's", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  await railFillsTheRight(page, "evidence");
  await extract(page, id);
  await railFillsTheRight(page, "check");
  await expect(page.getByTestId("evidence-rail").locator("figure")).toHaveCount(0);
  await confirmAll(page, id);
  await railFillsTheRight(page, "report");
  const rail = page.getByTestId("evidence-rail");
  // the first receipt is Rp 2.500.000: the scammer's request names it (the victim's "Sudah saya transfer." names none);
  // never the second transfer's Rp 1.500.000 under it (R4 review I1)
  await expect(rail.locator("mark.pen-mark")).toHaveText("Rp 2.500.000");
  await expect(rail).not.toContainText("1.500.000");
  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await railFillsTheRight(page, "case home");
  await expect(page.getByTestId("evidence-rail").locator("mark.pen-mark")).toHaveText("Rp 2.500.000");
});
