// V3 Task 1: the case shell (design-direction-v3 §4 "App") on the India sample case: the step rail with the screen's own
// step current, the case file pane (a closed "Case details" disclosure below 1180 px), and on a phone the 56 px top bar,
// the step line with its four bars, and nothing the sticky chrome covers.
import { expect, test } from "@playwright/test";
import { cleanupCoreCases, demoFilesReady, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { coveredByBars, v3Audit } from "./helpers/v3";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const caseFileRows = ["Files", "Paid at", "Amount", "UTR", "Paid to"];

test("desktop: the rail, the current step and the case file; at 1100 the case file is a closed disclosure", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const rail = page.getByRole("navigation", { name: "Steps" });
  await expect(rail.getByRole("list", { name: "Your progress" }).locator(":scope > li")).toHaveCount(4);
  await expect(rail.getByRole("link", { name: "Evidence" })).toHaveAttribute("aria-current", "step");
  await expect(rail.getByRole("link", { name: "Your case" })).toHaveAttribute("href", /\/case\/[0-9a-f-]{36}$/);
  await expect(rail.getByRole("note", { name: "Sample case with sample files. Nothing is filed." })).toBeVisible();
  await expect(page.getByRole("banner").getByText("Sample case", { exact: true })).toBeVisible();
  const pane = page.getByRole("complementary", { name: "Case file" });
  await expect(pane).toBeVisible();
  await expect(pane.locator("dt")).toHaveText(caseFileRows);
  await expect(page.locator("details.casefile-m")).toBeHidden();
  const values = await pane.locator("dd").allTextContents();

  await page.setViewportSize({ width: 1100, height: 900 });
  await expect(pane).toBeHidden();
  const details = page.locator("details.casefile-m");
  await expect(details).toBeVisible();
  await expect(details).not.toHaveAttribute("open", "");
  const summary = details.locator("summary");
  await expect(summary).toContainText("Case details");
  await summary.click();
  await expect(details.locator("dt")).toHaveText(caseFileRows);
  await expect(details.locator("dd")).toHaveText(values);
});

test("phone: the 56 px top bar, the step line and its bars, the disclosure, the v3 checks and nothing under the bars", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  expect((await page.locator(".topbar").boundingBox())!.height).toBe(56);
  const mstep = page.locator(".mstep");
  await expect(mstep).toBeVisible();
  await expect(mstep.locator("> span").first()).toHaveText("Evidence, step 1 of 4");
  const bars = mstep.locator(".bar i");
  await expect(bars).toHaveCount(4);
  const colours = await bars.evaluateAll((is) => is.map((i) => getComputedStyle(i).backgroundColor));
  expect(colours.filter((c) => c === "rgb(12, 85, 99)")).toHaveLength(1);
  await expect(page.locator("details.casefile-m summary")).toBeVisible();
  await expect(page.locator("nav.rail")).toBeHidden(); // the step line stands in for the rail
  await v3Audit(page, "evidence 390");
  expect(await coveredByBars(page)).toEqual([]);
});
