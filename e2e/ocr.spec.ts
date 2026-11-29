import { expect, test } from "@playwright/test";

test("on-device OCR reads the demo UPI receipt", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!["localhost", "127.0.0.1"].includes(u.hostname) && u.protocol.startsWith("http")) external.push(r.url());
  });
  await page.goto("/dev/ocr");
  await expect(page.getByTestId("amount")).toHaveText("49999.00", { timeout: 60_000 });
  await expect(page.getByTestId("ref")).toHaveText("418297365012");
  // OCR + parse itself (worker already cold-started inside the measured span) stays within budget.
  const ms = Number(await page.getByTestId("ms").textContent());
  expect(ms).toBeLessThan(3000);
  expect(external).toEqual([]);
});
