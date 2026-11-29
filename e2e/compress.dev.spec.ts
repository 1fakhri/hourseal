import { expect, test } from "@playwright/test";

test("compressImage keeps a 4 MB PNG under 1 MB", async ({ page }) => {
  await page.goto("/dev/compress");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("out-size")).not.toHaveText("", { timeout: 60_000 });
  const inSize = Number(await page.getByTestId("in-size").textContent());
  const outSize = Number(await page.getByTestId("out-size").textContent());
  expect(inSize).toBeGreaterThanOrEqual(4_000_000);
  expect(outSize).toBeGreaterThan(0);
  expect(outSize).toBeLessThanOrEqual(1024 * 1024);
  await expect(page.getByTestId("out-type")).toHaveText("image/jpeg");
});

test("compressImage refuses to shrink a receipt below legibility and says so", async ({ page }) => {
  await page.goto("/dev/compress");
  await page.getByTestId("run-tiny").click();
  await expect(page.getByTestId("err")).toContainText("too large to upload", { timeout: 60_000 });
});
