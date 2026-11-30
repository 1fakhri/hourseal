// F4 production check: the India and Indonesia demos through the new Check flow, the report's story card and the seal.
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { answerCheck, demoFilesReady, extract, readStory, startDemo } from "../e2e/helpers/coreLoop";

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const shot = async (page: Page, name: string) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.addStyleTag({ content: "[data-sticky-bar],header.sticky,.sticky{position:static!important}" });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/f4-prod-${name}.png`, fullPage: true });
};

for (const [tile, tz, files] of [["India", "Asia/Kolkata", 2], ["Indonesia", "Asia/Jakarta", 3]] as const) {
  test.describe(tile, () => {
    test.use({ timezoneId: tz });
    test(`${tile} demo on production`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      const id = await startDemo(page, tile, { fresh: true });
      await demoFilesReady(page, files);
      await extract(page, id);
      await shot(page, `${tile.toLowerCase()}-check-1440`);
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `${tile.toLowerCase()}-check-390`);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible();
      await answerCheck(page);
      await shot(page, `${tile.toLowerCase()}-check-done-1440`);
      await page.getByRole("button", { name: "Everything's right: make my report" }).click();
      await page.waitForURL(new RegExp(`/case/${id}/report$`));
      await readStory(page);
      await shot(page, `${tile.toLowerCase()}-report-1440`);
      await page.getByRole("button", { name: "Seal my evidence pack" }).click();
      await page.waitForURL(new RegExp(`/case/${id}/pack$`));
      await expect(page.getByTestId("pack-tsa-time")).toBeVisible({ timeout: 90_000 });
      await shot(page, `${tile.toLowerCase()}-pack-1440`);
    });
  });
}
