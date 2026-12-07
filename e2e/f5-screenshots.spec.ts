// F5: the hero frames (the golden-hour clock, "What the AI sees", the seal certificate, the verify verdict green and
// red) and every other screen F5 touched, at 1440 and 390, light and dark, with each page's height recorded. Only
// runs with SHOTS=1:
// `SHOTS=1 npx playwright test e2e/f5-screenshots.spec.ts --project=chromium --workers=1`.
// Real dev Supabase, /api/extract and /api/seal on the demo cases; verify states from real sealed packs.
// Viewport frames (no sticky header mid-page); "-full" frames unstick the header for a full-page capture.
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { contrastFailures } from "./helpers/contrast";
import { answerCheck, cleanupCoreCases, demoFilesReady, extract, readStory, startDemo } from "./helpers/coreLoop";
import { fixtureFiles, Sealer, type SealedPack } from "./helpers/seal";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
// F5_PREFIX=f5-prod for the production run (baseURL set to the deployment), so the local frames stay
const PFX = process.env.F5_PREFIX ?? "f5";
// next to the frames: Playwright empties test-results at the start of every run
const HEIGHTS = resolve(OUT, `${PFX}-heights.json`);
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const heights: Record<string, number> = existsSync(HEIGHTS) ? JSON.parse(readFileSync(HEIGHTS, "utf8")) : {};
const SWEEP = resolve(OUT, `${PFX}-sweep.json`);
const sweep: Record<string, { contrast: string[]; targets: string[] }> = existsSync(SWEEP) ? JSON.parse(readFileSync(SWEEP, "utf8")) : {};

/** Actions whose hit area is under 48 px high (or wide), except links inside a sentence. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("a[href], button, summary, [role=button], label:has(input[type=radio]), label:has(input[type=checkbox])")) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || !el.checkVisibility() || cs.visibility === "hidden" || el.closest("[hidden],[aria-hidden=true],nextjs-portal")) continue;
      if (cs.display === "inline" && el.closest("p, li")) continue; // a link inside a sentence
      if (el.classList.contains("sr-only") || cs.position === "absolute" && r.width <= 1) continue;
      if (r.height < 47.5 || r.width < 47.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}
const HIDE_DEV = "nextjs-portal{display:none!important}";

type ShotOpts = { dark?: boolean; full?: boolean; widths?: number[]; at?: (page: Page) => Promise<void> };
/** One frame per width (and theme). `at` positions the frame (scrolls to the subject) after each resize. */
async function shot(page: Page, name: string, { dark = false, full = false, widths = [1440, 390], at }: ShotOpts = {}) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  for (const w of widths) {
    await page.addStyleTag({ content: HIDE_DEV }); // again after each reload
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 0));
    heights[`${name}-${w}`] = await page.evaluate(() => document.documentElement.scrollHeight);
    if (full) {
      await page.addStyleTag({ content: "header.sticky,.sticky,[data-sticky-bar]{position:static!important}" });
      // entrances start when they scroll into view (the AI-sees morph): pass by them and let them finish first,
      // or the full-page capture (which makes everything "in view") catches them at their first frame
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        const panel = document.querySelector('[aria-labelledby="ai-sees-title"]');
        panel?.scrollIntoView({ block: "center" });
      });
      await page.waitForTimeout(2500);
      await page.evaluate(() => window.scrollTo(0, 0));
    } else if (at) {
      await at(page);
      await page.waitForTimeout(300);
    }
    await page.screenshot({ path: `${OUT}/${PFX}-${name}-${w}${dark ? "-dark" : ""}.png`, fullPage: full });
    sweep[`${name}-${w}${dark ? "-dark" : ""}`] = { contrast: await contrastFailures(page), targets: await smallTargets(page) };
    if (full) {
      await page.reload(); // the sticky header comes back
      await page.waitForTimeout(3000); // and any entrance (the AI-sees morph) finishes before the next frame
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(HEIGHTS, JSON.stringify(heights, null, 2));
  writeFileSync(SWEEP, JSON.stringify(sweep, null, 2));
}
const both = async (page: Page, name: string, o: ShotOpts = {}) => {
  await shot(page, name, o);
  await shot(page, name, { ...o, dark: true });
};
/** Scrolls so `sel` sits just under the sticky header. */
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - header - 16);
  }, sel);
};

async function walk(page: Page, tile: "India" | "Indonesia", tag: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, tile);
  await demoFilesReady(page, tile === "India" ? 2 : 3);

  // evidence: the before/after, mid-morph and done
  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded(); // the morph starts when the panel comes into view
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await both(page, `${tag}-ai-sees`, { at: under('[aria-labelledby="ai-sees-title"]') });
  await both(page, `${tag}-evidence`, { full: true });
  if (tag === "in") {
    // the pane switch exists only below md (both panes sit side by side at 1440: that frame is in-ai-sees-1440)
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.getByRole("button", { name: "On your phone" }).click();
    await both(page, `${tag}-ai-sees-phone`, { widths: [390], at: under('[aria-labelledby="ai-sees-title"]') });
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.getByRole("button", { name: "Sent to the AI" }).click();
    // the morph caught mid-way: reload and capture as the labels arrive
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.addStyleTag({ content: HIDE_DEV });
    await panel.waitFor();
    await under('[aria-labelledby="ai-sees-title"]')(page);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${PFX}-in-ai-sees-morph-1440.png` });
    await expect(panel).toHaveAttribute("data-state", "done", { timeout: 20_000 });
    // the date order answered: real dates in both panes
    const order = page.getByRole("button", { name: /^Day first/ });
    if (await order.count()) {
      await order.click();
      await expect(order).toHaveCount(0);
      await page.waitForTimeout(500);
      await shot(page, `${tag}-ai-sees-dated`, { widths: [1440], at: under('[aria-labelledby="ai-sees-title"]') });
    }
  }

  // the demo chat is dated today: on days 1 to 12 the date order is asked first (India answered it above)
  const order = page.getByRole("button", { name: /^Day first/ });
  if (tag !== "in" && (await order.count())) {
    await order.click();
    await expect(order).toHaveCount(0);
  }

  // case home: the clock as the hero
  await page.goto(`/case/${id}`);
  await expect(page.locator('[data-clock="hero"]')).toBeVisible();
  await both(page, `${tag}-home`);

  await page.goto(`/case/${id}/evidence`);
  await extract(page, id);
  await both(page, `${tag}-check`); // the compact clock in the header
  await answerCheck(page);
  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await readStory(page);
  await both(page, `${tag}-report`);
  // India: the call card's actions next to the sticky Seal (one filled primary: Seal; Call 1930 is secondary here)
  if (tag === "in") await both(page, `${tag}-report-call`, { at: under('a[href="tel:1930"]') });

  // sealing: the rail on Seal, then the certificate. The seal request is held for a moment (then sent unchanged)
  // so the in-progress state stays on screen for its four frames (1440 and 390, light and dark)
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/seal", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Seal my evidence pack" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("list", { name: "Sealing progress" })).toBeVisible();
  await both(page, `${tag}-sealing`);
  await expect(page.getByRole("list", { name: "Sealing progress" })).toBeVisible(); // still sealing in every frame
  const sent = page.waitForResponse("**/api/seal");
  release();
  await sent; // unroute only after the held request went through (unrouting first drops it)
  await page.unroute("**/api/seal");
  await expect(page.getByTestId("certificate")).toBeVisible({ timeout: 60_000 });
  await both(page, `${tag}-sealed`, { at: under('[data-testid="certificate"]') });
  await both(page, `${tag}-pack`, { full: true });
  return id;
}

test("India demo: clock, what the AI sees, seal certificate", async ({ page }) => {
  test.setTimeout(420_000);
  await walk(page, "India", "in");
});

test("Indonesia demo: the same clock and certificate", async ({ page }) => {
  test.setTimeout(420_000);
  await walk(page, "Indonesia", "id");
});

test("landing, demo chooser and my cases", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await expect(page.getByTestId("why-now")).toBeVisible();
  await both(page, "landing");
  await shot(page, "landing-full", { full: true, widths: [1440, 390] });
  await page.goto("/demo");
  await both(page, "demo");
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await page.goto("/cases");
  await expect(page.getByTestId("case-summary").first()).toBeVisible();
  await both(page, "cases");
  // the delete sheet: "Keep it" first (a bottom sheet at 390, a dialog at 1440)
  await page.getByRole("article").first().getByRole("button", { name: /Delete/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await both(page, "cases-delete");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test.describe("verify", () => {
  const f = fixtureFiles();
  const file = (name: string, buffer: Buffer) => ({ name, mimeType: "text/plain", buffer });
  let sealer: Sealer;
  let pack: SealedPack;
  let bad: SealedPack;
  test.beforeAll(async ({ baseURL }) => {
    test.setTimeout(90_000);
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

  test("green, red, not found and failed", async ({ page }) => {
    test.setTimeout(240_000);
    const fresh = async () => {
      await page.goto(`/verify/${pack.slug}`);
      await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 20_000 });
    };
    await fresh();
    await both(page, "verify-start");
    // below the fold: what was sealed, before any drop (neutral name, kind, size, Not checked yet)
    await expect(page.getByRole("region", { name: "Sealed files" }).getByRole("listitem")).toHaveCount(2);
    await both(page, "verify-start-list", { at: under('[aria-labelledby$="-sealed"]') });
    // red: one unchanged, one different
    await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt), file("edited.txt", f.edited)]);
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different");
    await page.waitForTimeout(700);
    await both(page, "verify-red");
    // green: every sealed file unchanged
    await fresh();
    await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt), file("chat.txt", f.chat)]);
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged");
    await page.waitForTimeout(700);
    await both(page, "verify-green");
    // failed seal
    await page.goto(`/verify/${bad.slug}`);
    await expect(page.getByText("Timestamp not confirmed")).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Choose files to check").setInputFiles([file("receipt.txt", f.receipt)]);
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unconfirmed");
    await page.waitForTimeout(500);
    await both(page, "verify-failed");
    // not found
    await page.goto("/verify/aaaaaaaaaaaaaaaaaaaaaa");
    await expect(page.getByRole("heading", { name: "We can't find that sealed pack" })).toBeVisible();
    await both(page, "verify-not-found");
  });
});
