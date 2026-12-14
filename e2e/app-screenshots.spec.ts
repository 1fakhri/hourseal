// Captures the Task 10a screens for the pitch and for design review (desktop 1440 and mobile 390).
// Only runs with SHOTS=1: `SHOTS=1 npx playwright test e2e/app-screenshots.spec.ts --project=chromium`.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { cleanupCases, hasSupabaseEnv, openCase } from "./helpers/cases";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(async () => {
  await cleanupCases();
});

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/10a-${name}.png`, fullPage: true });
};

test.describe("dark", () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Kolkata", colorScheme: "dark" });
  test("landing and case home, dark theme", async ({ page }) => {
    await page.goto("/");
    await shot(page, "landing-mobile-dark");
    await openCase(page, "India");
    await expect(page.getByRole("heading", { name: "Call 1930 now" })).toBeVisible();
    await shot(page, "case-in-mobile-dark");
  });
});

for (const [tag, w, h] of [
  ["desktop", 1440, 900],
  ["mobile", 390, 844],
] as const) {
  test.describe(tag, () => {
    test.use({ viewport: { width: w, height: h }, timezoneId: "Asia/Kolkata" });

    test(`landing, start, my cases (empty) ${tag}`, async ({ page }) => {
      await page.goto("/");
      await shot(page, `landing-${tag}`);
      await page.goto("/start");
      await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
      await shot(page, `start-${tag}`);
      await page.goto("/cases");
      await expect(page.getByText("No cases yet.")).toBeVisible();
      await shot(page, `cases-empty-${tag}`);
      await page.goto("/case/00000000-0000-4000-8000-000000000000");
      await expect(page.getByRole("heading", { name: "This case isn't on this device" })).toBeVisible();
      await shot(page, `case-missing-${tag}`);
    });

    test(`case home India + Indonesia, my cases ${tag}`, async ({ page }) => {
      await openCase(page, "India");
      await expect(page.getByRole("heading", { name: "Call 1930 now" })).toBeVisible();
      await shot(page, `case-in-${tag}`);
      await page.getByRole("button", { name: "I've called 1930" }).click();
      await shot(page, `case-in-called-${tag}`);
      await page.goto("/cases");
      const entry = page.getByRole("table").getByRole("row").filter({ has: page.getByRole("cell") }).or(page.getByRole("main").getByRole("list", { name: "My cases" }).getByRole("listitem")).first();
      await expect(entry).toBeVisible();
      await shot(page, `cases-one-${tag}`);
      await entry.getByRole("button", { name: /^Delete this case/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await shot(page, `cases-dialog-${tag}`);
      await page.keyboard.press("Escape");
      await openCase(page, "Indonesia");
      await expect(page.getByRole("heading", { name: "Report to IASC within the hour" })).toBeVisible();
      await shot(page, `case-id-${tag}`);
    });
  });
}
