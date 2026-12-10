// U2 (UI gate 2 fixes): one frame set per blocker and major, at 1440 and 390, light and dark, with the contrast,
// target and text-under-actions sweep for each, and the B2 viewport test (both mismatch panels, both rings and both
// "Use ..." buttons in the first screen). Only runs with SHOTS=1, against a local production build in rules-only mode:
// `SHOTS=1 npx playwright test e2e/u2-screenshots.spec.ts --project=chromium --workers=1`.
// Writes only pitch/screenshots/dev/u2-* (never another prefix).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { contrastFailures, smallTargets, textUnderActions } from "./helpers/contrast";
import { answerCheck, cleanupCoreCases, demoFilesReady, extract, localFile, readStory, seal, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const PFX = "u2";
const SWEEP = resolve(OUT, `${PFX}-sweep.json`);
const B2 = resolve(OUT, `${PFX}-b2-viewport.json`);
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

// merged with the last run's, so a partial rerun (U2_NO_SEAL=1: the seal limiter allows 10 an hour) keeps the rest
const sweep: Record<string, { contrast: string[]; targets: string[]; under: string[]; axe?: string[] }> = existsSync(SWEEP) ? JSON.parse(readFileSync(SWEEP, "utf8")) : {};
const b2: Record<string, unknown> = existsSync(B2) ? JSON.parse(readFileSync(B2, "utf8")) : {};
const HIDE_DEV = "nextjs-portal{display:none!important}";

type ShotOpts = { widths?: number[]; at?: (page: Page) => Promise<void>; full?: boolean };
async function shot(page: Page, name: string, dark: boolean, { widths = [1440, 390], at, full = false }: ShotOpts = {}) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  for (const w of widths) {
    await page.addStyleTag({ content: HIDE_DEV });
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (at) {
      await at(page);
      await page.waitForTimeout(300);
    }
    const key = `${name}-${w}${dark ? "-dark" : ""}`;
    await page.screenshot({ path: `${OUT}/${PFX}-${key}.png`, fullPage: full });
    const axe = (await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    sweep[key] = { contrast: await contrastFailures(page), targets: await smallTargets(page), under: await textUnderActions(page), axe };
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(SWEEP, JSON.stringify(sweep, null, 2));
}
const both = async (page: Page, name: string, o: ShotOpts = {}) => {
  await shot(page, name, false, o);
  await shot(page, name, true, o);
};
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - header - 16);
  }, sel);
};

/** B2: in the first screen (no scroll), what of the open mismatch shows. */
async function mismatchInView(page: Page) {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const inView = (el: Element | null) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= vh;
    };
    const m = document.querySelector("[data-mismatch]");
    const sides = m ? [...m.querySelectorAll("[data-side]")] : [];
    const uses = m ? [...m.querySelectorAll("button")].filter((b) => /^Use /.test(b.textContent ?? "")) : [];
    const rings = m ? [...m.querySelectorAll("mark, [class*='outline-accent-ink']")].filter((x) => (x as HTMLElement).checkVisibility?.() !== false) : [];
    return {
      mismatchTop: m?.getBoundingClientRect().top ?? null,
      sentence: inView(m?.querySelector("p") ?? null),
      sides: sides.map(inView),
      uses: uses.filter((u) => (u as HTMLElement).checkVisibility?.() !== false).map(inView),
      rings: rings.map(inView),
      viewport: vh,
    };
  });
}

async function walk(page: Page, tile: "India" | "Indonesia", tag: "in" | "id") {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, tile);
  await demoFilesReady(page, tag === "in" ? 2 : 3);
  const order = page.getByRole("button", { name: /^Day first/ });
  if (await order.count()) await order.click();

  // M1, M11, M6: What the AI sees (one label per person, [CASE-n]/[REF-n], counts by kind); the phone's first screen
  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await both(page, `${tag}-ai-sees`, { at: under('[aria-labelledby="ai-sees-title"]') });
  await both(page, `${tag}-evidence-extract`, { widths: [1440], at: under("#extract-title") });

  // m30: the home's title from the receipts
  await page.goto(`/case/${id}`);
  await expect(page.locator('[data-clock="hero"]')).toBeVisible();
  await both(page, `${tag}-home`);

  await page.goto(`/case/${id}/evidence`);
  await extract(page, id);
  // B2, M7, M10: the Check screen's first frame; the mismatch hero above the fold
  await page.waitForTimeout(800);
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.scrollTo(0, 0));
    b2[`${tag}-${w}`] = await mismatchInView(page);
  }
  writeFileSync(B2, JSON.stringify(b2, null, 2));
  await both(page, `${tag}-check`);

  if (tag === "in") {
    // M15: the chat's amount used; the numbers beat keeps "differs from your receipt"
    const amount = page.locator('[data-mismatch="amount"]');
    await amount.getByRole("button", { name: /^Use .+ \(chat\)$/ }).click();
    await expect(amount).toHaveCount(0);
  }
  // the rest of the mismatches, then each beat as it opens
  for (let i = 0; i < 4; i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.getAttribute("data-beat")) !== "mismatch") break;
    await open.getByRole("button", { name: /^Use .+ \(receipt\)$/ }).first().click();
    await page.waitForTimeout(400);
  }
  // M8, M9, M15: the numbers beat
  await both(page, `${tag}-numbers`, { at: under('section[data-beat="numbers"]') });
  await answerCheck(page);
  // M2, m3, m13, m19: the suspects (the case number typed as one, asked, never pre-answered)
  await page.locator('section[data-beat="suspects"]').getByRole("button", { name: /^Change/ }).first().click().catch(() => {});
  await both(page, `${tag}-suspects`, { at: under('section[data-beat="suspects"]') });
  // the sticky final action, now actionable
  await both(page, `${tag}-check-ready`);

  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await readStory(page);
  // M14 (Indonesia's IASC first), B3 (the IASC chronology), M15 (the report's note), m7, m8
  await both(page, `${tag}-report`);
  if (tag === "id") {
    await both(page, "id-iasc-form", { at: under("#iasc-forms-title") });
    await both(page, "id-iasc-chronology", { at: async (p) => p.getByText("Kronologi Kejadian", { exact: false }).first().scrollIntoViewIfNeeded() });
  } else {
    await both(page, "in-report-choices", { at: async (p) => p.locator("[data-receipt-gap]").first().scrollIntoViewIfNeeded() });
    await both(page, "in-bank-letter", { at: async (p) => p.getByText("The Branch Manager", { exact: false }).first().scrollIntoViewIfNeeded() });
  }

  if (process.env.U2_NO_SEAL) return;
  // B1: the sealed pack's verify link is the public site; M13, m12: the verify page names the pack, local time first
  const sealed = await seal(page, id);
  await expect(page.getByTestId("pack-verify-link")).toContainText("https://hourseal.vercel.app/verify/");
  await expect(page.getByTestId("pack-verify-link")).toHaveAttribute("title", /^https:\/\/hourseal\.vercel\.app\/verify\//);
  await both(page, `${tag}-pack`, { at: under('[data-testid="pack-verify-link"]') });
  await both(page, `${tag}-sealed`);
  // the files as sealed (the demo receipt is made for each case): read from this device before leaving the case
  const sealedFiles = tag === "in" ? { chat: await localFile(page, id, "in-chat.zip"), receipt: await localFile(page, id, "in-receipt.png") } : null;
  await page.goto(`/verify/${sealed.public_slug}`);
  await expect(page.getByTestId("pack-title")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 20_000 });
  await both(page, `${tag}-verify`);
  if (tag === "in") {
    // M3: one file changed by a byte: the red verdict says only that
    const receipt = Buffer.from(sealedFiles!.receipt.buffer);
    receipt[receipt.length - 1] ^= 1;
    const chat = sealedFiles!.chat.buffer;
    await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
    await page.getByLabel("Choose files to check").setInputFiles([
      { name: "in-chat.zip", mimeType: "application/zip", buffer: chat },
      { name: "in-receipt.png", mimeType: "image/png", buffer: receipt },
    ]);
    await expect(page.getByTestId("verdict")).toContainText("1 file is different", { timeout: 20_000 });
    await both(page, "in-verify-red", { at: under('[data-testid="verdict"]') });
  }
}

test("U2 frames: India", async ({ page }) => {
  test.setTimeout(600_000);
  await walk(page, "India", "in");
});

test("U2 frames: Indonesia", async ({ page }) => {
  test.setTimeout(600_000);
  await walk(page, "Indonesia", "id");
});

test("U2 frames: landing, demo chooser, cases", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await both(page, "landing"); // M12: no ghost card edge
  await page.goto("/demo");
  await both(page, "demo"); // m23: no IN/ID badges
  await page.goto("/cases");
  await page.waitForTimeout(1500);
  await both(page, "cases"); // m18: the masked UPI ID in mono
});
