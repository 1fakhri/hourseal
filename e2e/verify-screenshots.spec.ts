// Captures the verify page states for the pitch (desktop 1440 and mobile 390) and runs axe on each.
// Only runs with SHOTS=1: `SHOTS=1 npx playwright test e2e/verify-screenshots.spec.ts --project=chromium`.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fixtureFiles, hasSealEnv, Sealer, type SealedPack } from "./helpers/seal";

test.skip(!hasSealEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const f = fixtureFiles();
const file = (name: string, buffer: Buffer) => ({ name, mimeType: "text/plain", buffer });
let sealer: Sealer;
let pack: SealedPack;
let bad: SealedPack;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(90_000);
  mkdirSync(OUT, { recursive: true });
  sealer = new Sealer();
  await sealer.start(baseURL!);
  pack = await sealer.seal(
    [
      { kind: "receipt", mime: "text/plain", bytes: f.receipt },
      { kind: "chat_export", mime: "text/plain", bytes: f.chat },
    ],
    1,
    null,
  );
  bad = await sealer.seal([{ kind: "receipt", mime: "text/plain", bytes: f.receipt }], 2, pack.packId);
  await sealer.tamperTsr(bad.slug);
});
test.afterAll(async () => {
  await sealer?.cleanup();
});

async function states(page: Page, tag: string) {
  await page.goto(`/verify/${pack.slug}`);
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `${OUT}/verify-${tag}-1-start.png`, fullPage: true });
  await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt), file("edited.txt", f.edited)]);
  await expect(page.getByText("Different from the sealed file")).toBeVisible();
  await page.getByRole("button", { name: /show fingerprints/i }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/verify-${tag}-2-mixed.png`, fullPage: true });
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  await page.getByLabel("Choose files to check").setInputFiles([file("chat.txt", f.chat)]);
  await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different"); // the edited file is still listed
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/verify-${tag}-3-all-checked.png`, fullPage: true });
  await page.goto(`/verify/${bad.slug}`);
  await expect(page.getByText("Timestamp not confirmed")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt)]);
  await expect(page.getByText("but the seal itself is not confirmed")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/verify-${tag}-5-failed.png`, fullPage: true });
  await page.goto("/verify/aaaaaaaaaaaaaaaaaaaaaa");
  await expect(page.getByRole("heading", { name: "We can't find that sealed pack" })).toBeVisible();
  await page.screenshot({ path: `${OUT}/verify-${tag}-4-not-found.png`, fullPage: true });
}

test("desktop 1440", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await states(page, "desktop");
});
test("mobile 390", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await states(page, "mobile");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= 390)).toBe(true);
});
