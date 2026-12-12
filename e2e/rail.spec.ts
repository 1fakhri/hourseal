// Taste-7 ruling 1: from 1080 px every in-case screen is 8 columns of content beside a 4-column rail (the receipt crop,
// the chat line that matters, the seal slot), so no screen leaves the right of the page empty. At 1440 x 900 the rail
// is on screen on case home, evidence, check, report and seal, and it fills the right 35% of the viewport; under
// 1080 px it is gone. Runs the real extraction and seal (rate limited per session): --workers=1.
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

  await confirmAll(page, id);
  await railFillsTheRight(page, "report");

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
