// Captures the Task 10b core-loop screens and states for the pitch and design review (1440 and 390).
// Only runs with SHOTS=1: `SHOTS=1 npx playwright test e2e/core-screenshots.spec.ts --project=chromium --workers=1`.
// Real dev Supabase, /api/extract and /api/seal. Two states are staged by editing the real /api/extract response
// in the browser (provider "rules", a dropped field, an unsure suspect), and two by delaying a response so the
// progress lists can be captured; everything else is the live product.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { addEvidence, checkAiSees, cleanupCoreCases, confirmAll, demo, extract, seal, startFromLanding } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
// each case in its own country's zone (the start screen takes the zone from the phone)
test.use({ timezoneId: "Asia/Kolkata" });

async function shot(page: Page, name: string, both = true) {
  for (const [w, h, tag] of both ? ([[1440, 900, "desktop"], [390, 844, "mobile"]] as const) : ([[1440, 900, "desktop"]] as const)) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(900);
    // a full-page capture: from the top, with the sticky header and action bar in their place
    await page.evaluate(() => window.scrollTo(0, 0));
    const unstick = await page.addStyleTag({ content: "[data-sticky-bar],header.sticky,.sticky{position:static!important}" });
    await page.screenshot({ path: `${OUT}/10b-${name}-${tag}.png`, fullPage: true });
    await unstick.evaluate((el) => (el as Element).remove());
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("India: evidence, review, report, pack", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startFromLanding(page, "India");
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await shot(page, "evidence-empty");
  await page.goto(`/case/${id}`);

  // the token morph, mid-way (desktop only)
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles([demo("in-chat.zip"), demo("in-receipt.png")]);
  await expect(page.getByRole("list", { name: "Your files" }).getByText(/Reading|Getting the receipt reader|Starting the receipt reader/)).toHaveCount(0, { timeout: 90_000 });
  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(260);
  await panel.screenshot({ path: `${OUT}/10b-ai-sees-morph-desktop.png` });
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 15_000 });
  await panel.screenshot({ path: `${OUT}/10b-ai-sees-done-desktop.png` });
  await page.getByRole("radio", { name: "Meera Iyer" }).check();
  await shot(page, "evidence-files");

  // the extraction step list: hold the response for a moment
  await page.route("**/api/extract", async (route) => {
    const res = await route.fetch();
    await new Promise((r) => setTimeout(r, 2500));
    await route.fulfill({ response: res });
  });
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect(page.getByRole("list", { name: "Extraction progress" })).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole("list", { name: "Extraction progress" }).locator("xpath=ancestor::section[1]").screenshot({ path: `${OUT}/10b-extracting-desktop.png` });
  await page.waitForURL(new RegExp(`/case/${id}/review$`), { timeout: 120_000 });
  await page.unroute("**/api/extract");
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible();
  await shot(page, "review-mismatch");

  // mobile: the mismatch, the receipt and the chat side by side (stacked)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  // an element capture: the sticky action bar must not sit on top of it
  const unstick = await page.addStyleTag({ content: "[data-sticky-bar]{position:static!important}" });
  await page.locator('section[data-beat="mismatch"]').screenshot({ path: `${OUT}/10b-review-source-mobile.png` });
  await unstick.evaluate((el) => (el as Element).remove());
  await page.setViewportSize({ width: 1440, height: 900 });

  // the FIR number is asked about as a possible case number: the helper says it is not the scammer's
  await confirmAll(page, id);
  await shot(page, "report-in");
  await page.goBack();
  await expect(page.getByRole("button", { name: "Everything's right: make my report" })).toBeEnabled();
  await shot(page, "review-confirmed");
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();

  // the sealing step list: hold the response for a moment
  await page.route("**/api/seal", async (route) => {
    const res = await route.fetch();
    await new Promise((r) => setTimeout(r, 2500));
    await route.fulfill({ response: res });
  });
  await page.getByRole("button", { name: "Seal my evidence pack" }).click();
  await expect(page.getByRole("list", { name: "Sealing progress" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/10b-sealing-desktop.png`, fullPage: true });
  await expect(page.getByTestId("pack-tsa-time")).toBeVisible({ timeout: 60_000 });
  await page.unroute("**/api/seal");
  await shot(page, "pack-sealed");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/10b-pack-sealed-mobile-dark.png`, fullPage: true });
  await page.goto(`/case/${id}/review`);
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/10b-review-mobile-dark.png`, fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });

  const href = await page.goto(`/case/${id}/pack`).then(() => page.getByRole("link", { name: /Open verify page/ }).first().getAttribute("href"));
  await page.goto(href!);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(demo("in-receipt.png"));
  await expect(page.getByText("Unchanged since sealing", { exact: true })).toBeVisible({ timeout: 20_000 });
  await shot(page, "verify-unchanged");
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  test("Indonesia: two IASC forms, compressed proofs; staged rules fallback with an unsure suspect", async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const id = await startFromLanding(page, "Indonesia");
    await addEvidence(page, id, ["id-chat.zip", "id-receipt-1.png", "id-receipt-2.png"], "Dewi Lestari");
    await checkAiSees(page, [], "[ACC-1]");
    await shot(page, "evidence-files-id");

    // staged: the AI unavailable (rules), one receipt detail not sent, the victim's own phone flagged as unsure
    await page.route("**/api/extract", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.provider = "rules";
      body.droppedFields = ["payeeName"];
      const ph = (body.suspects as Array<{ kind: string; needsReview?: true }>).find((s) => s.kind === "PH");
      if (ph) ph.needsReview = true;
      else if (body.suspects.length) body.suspects[body.suspects.length - 1].needsReview = true;
      await route.fulfill({ response: res, json: body });
    });
    await extract(page, id);
    await page.unroute("**/api/extract");
    await shot(page, "review-rules-needsreview");
    await confirmAll(page, id);
    await expect(page.getByRole("tablist", { name: /IASC forms/ }).getByRole("tab")).toHaveCount(2);
    await expect(page.getByText(/Compressed to|Already under/).first()).toBeVisible({ timeout: 20_000 });
    await shot(page, "report-id");
    await page.getByRole("tablist", { name: /IASC forms/ }).getByRole("tab").nth(1).click();
    await expect(page.getByText(/Compressed to|Already under/).first()).toBeVisible({ timeout: 20_000 });
    await shot(page, "report-id-form2");
    await seal(page, id);
    await shot(page, "pack-sealed-id");
  });
});

test("date order choice for an ambiguous export", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startFromLanding(page, "India");
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const chat = ["05/11/2026, 21:38 - Asha Rao: Sir, is this the bank?", "05/11/2026, 21:40 - Vikram Das: Yes madam, send ₹2,000 to verify"].join("\n");
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles({ name: "WhatsApp Chat with Vikram Das.txt", mimeType: "text/plain", buffer: Buffer.from(chat) });
  await expect(page.getByRole("heading", { name: "Which way are the dates written?" })).toBeVisible();
  await shot(page, "evidence-date-order");
  expect(id).toBeTruthy();
});
