// U4 (defects from the final production capture): the item 7 viewport check (both mismatch answers inside the phone's
// first screen, for India's demo and for an Indonesian mismatch) and the frames of every affected screen at 1440 and
// 390. Only runs with SHOTS=1, against a local production build:
// `SHOTS=1 npx playwright test e2e/u4-screenshots.spec.ts --project=chromium --workers=1`.
// U4_ONLY=in|id|id-mismatch runs one walk. Writes only pitch/screenshots/dev/u4-* (never another prefix).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { answerCheck, cleanupCoreCases, demo, demoFilesReady, extract, readStory, seal, startDemo, startFromLanding } from "./helpers/coreLoop";
import { verifyLinkFits } from "./helpers/verifyLink";
import { wrapOverridesWin } from "./helpers/cascade";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const PFX = process.env.U4_PFX ?? "u4";
const VIEW = resolve(OUT, `${PFX}-viewport.json`);
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });
const only = process.env.U4_ONLY;

const view: Record<string, unknown> = existsSync(VIEW) ? JSON.parse(readFileSync(VIEW, "utf8")) : {};
const HIDE_DEV = "nextjs-portal{display:none!important}";

type ShotOpts = { widths?: number[]; at?: (page: Page) => Promise<void>; full?: boolean };
async function shot(page: Page, name: string, { widths = [1440, 390], at, full = false }: ShotOpts = {}) {
  for (const w of widths) {
    await page.addStyleTag({ content: HIDE_DEV });
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (at) {
      await at(page);
      await page.waitForTimeout(400);
    }
    await page.screenshot({ path: `${OUT}/${PFX}-${name}-${w}.png`, fullPage: full });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
/** `sel`'s top 16 px under the sticky header (as the app lands the picker, U4 item 9). */
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - header - 16, behavior: "instant" });
  }, sel);
};

/** Item 7: the open mismatch's visible "Use ..." buttons on the first screen (no scroll), with their words. */
async function answersInView(page: Page) {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const m = document.querySelector("[data-mismatch]");
    const uses = m ? [...m.querySelectorAll("button")].filter((b) => /^Use /.test(b.textContent ?? "") && b.checkVisibility()) : [];
    return {
      viewport: [window.innerWidth, vh],
      buttons: uses.map((b) => {
        const r = b.getBoundingClientRect();
        return { text: b.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), inView: r.top >= 0 && r.bottom <= vh };
      }),
    };
  });
}
async function measureMismatch(page: Page, tag: string, values: string[]) {
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.scrollTo(0, 0));
    const m = await answersInView(page);
    view[`${tag}-${w}`] = m;
    writeFileSync(VIEW, JSON.stringify(view, null, 2));
    expect(m.buttons, `${tag} at ${w}: two answers`).toHaveLength(2);
    for (const b of m.buttons) expect(b.inView, `${tag} at ${w}: "${b.text}" at ${b.top}-${b.bottom} of ${h}`).toBe(true);
    for (const v of values) expect(m.buttons.some((b) => b.text?.includes(v)), `${tag}: a button names ${v}`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("U4: India demo (items 1, 7, 8, 9, 10)", async ({ page }) => {
  test.skip(!!only && only !== "in");
  test.setTimeout(600_000);
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  // item 9: the demo's picker is already answered, so the page does not move; framed as the app lands a required one
  await shot(page, "in-04-picker", { at: under("[data-victim-picker]") });
  await extract(page, id);
  // item 7
  await measureMismatch(page, "in-mismatch", ["₹49,999", "₹50,000"]);
  await shot(page, "in-08-check-mismatch-1");
  for (let i = 0; i < 4; i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.getAttribute("data-beat")) !== "mismatch") break;
    await open.getByRole("button", { name: /^Use .+ \(receipt\)$/ }).first().click();
    await page.waitForTimeout(400);
  }
  await shot(page, "in-09-check-numbers", { at: under('section[data-beat="numbers"]') });
  // U5 item 5: on a narrow phone an amount's whitespace-normal wins over the unlayered .num (and the wrap over .mono)
  await page.setViewportSize({ width: 340, height: 800 });
  view["u5-cascade-numbers-340"] = await wrapOverridesWin(page.locator('section[data-beat="numbers"]'), "numbers beat at 340");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('section[data-state="open"]').getByRole("button", { name: "Yes, these match my receipt" }).click();
  // item 8: who-paid before any answer (the case-number row neutral, its question beside its pill)
  await expect(page.locator('section[data-beat="suspects"]')).toHaveAttribute("data-state", "open");
  await page.setViewportSize({ width: 340, height: 800 });
  view["u5-cascade-suspects-340"] = await wrapOverridesWin(page.locator('section[data-beat="suspects"]'), "who-paid beat at 340");
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(VIEW, JSON.stringify(view, null, 2));
  await shot(page, "in-10-check-who-paid", { at: under('section[data-beat="suspects"]') });
  await answerCheck(page);
  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await readStory(page, "in");
  // the India report carries the India story, never the Indonesian one (U5 fix round 1, Minor 5)
  await expect(page.getByText("Saya dihubungi", { exact: false })).toHaveCount(0);
  // item 1: the 1930 script and the portal's "Paid to" are the receipt's payee
  const card = page.getByText("I paid to UPI ID", { exact: false }).first();
  await expect(card).toHaveText(/I paid to UPI ID secure\.helpdesk\.mh@okaxis\./);
  await shot(page, "in-13-report", { full: true });
  await shot(page, "in-13-report-1930", { at: async (p) => p.getByText("Say this first").first().scrollIntoViewIfNeeded() });
  await shot(page, "in-14-report-portal", { at: async (p) => p.getByText("Paid to (account number / UPI ID)").first().scrollIntoViewIfNeeded() });
  await shot(page, "in-15-bank-letter", { at: async (p) => p.getByText("The Branch Manager", { exact: false }).first().scrollIntoViewIfNeeded() });
  // item 10: the whole verify URL
  await seal(page, id);
  await expect(page.getByTestId("pack-verify-link")).toHaveText(/^https:\/\/hourseal\.vercel\.app\/verify\/[A-Za-z0-9_-]{22}$/);
  // what shows, not only the text: never clipped, inside its card, never under Copy (U4 fix round 1)
  view["in-verify-link"] = await verifyLinkFits(page);
  writeFileSync(VIEW, JSON.stringify(view, null, 2));
  await shot(page, "in-17-sealed", { full: true });
  await shot(page, "in-18-pack-verify-link", { at: under('[data-testid="pack-verify-link"]') });
});

test("U4: Indonesia demo (items 2, 3, 4, 5, 6)", async ({ page }) => {
  test.skip(!!only && only !== "id");
  test.setTimeout(600_000);
  await page.context().clearCookies();
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  await extract(page, id);
  // items 5 and 6: no BRI length warning; each amount choice says where it comes from
  const numbers = page.locator('section[data-beat="numbers"]');
  await expect(numbers).not.toContainText("usually have");
  const ask = numbers.getByRole("group", { name: "How much did you send here?" });
  await expect(ask.locator("[data-choice-from]").first()).toHaveText("On your receipt");
  // U6 item 7: the fake "suspicious transaction" (Rp 12.500.000) is no longer offered as what she sent
  await expect(ask.locator("[data-choice-from]")).toHaveCount(1);
  await expect(ask).not.toContainText("12.500.000");
  await shot(page, "id-09-check-numbers", { at: under('section[data-beat="numbers"]') });
  await shot(page, "id-09b-check-amount-question", { at: async (p) => { await ask.scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, -200)); } });
  await answerCheck(page);
  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  // item 4: the story card before it is read
  const story = page.getByRole("region", { name: "Read this before it goes in your report" });
  await shot(page, "id-12c-story-card", { at: async () => story.scrollIntoViewIfNeeded() });
  await readStory(page, "id");
  // items 2 and 3
  const korban = page.getByText("Step 2: Data Korban", { exact: false }).first();
  await expect(page.getByText("We didn't find this", { exact: false })).toHaveCount(0);
  await shot(page, "id-13-report", { full: true });
  await shot(page, "id-14-iasc-forms", { at: async () => korban.scrollIntoViewIfNeeded() });
  await shot(page, "id-15-iasc-chronology", { at: async (p) => p.getByText("Kronologi Kejadian (Chronology, with times)").first().scrollIntoViewIfNeeded() });
  const letter = page.getByText("Nama pemilik rekening tujuan", { exact: false }).first();
  await expect(letter).toHaveText(/Nama pemilik rekening tujuan: PT Layanan Nasabah, PT Verifikasi Aman/);
  await shot(page, "id-16-police-letter", { at: async () => letter.scrollIntoViewIfNeeded() });
});

test("U4: an Indonesian mismatch and a picker waiting for an answer (items 7, 9)", async ({ page }) => {
  test.skip(!!only && only !== "id-mismatch");
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startFromLanding(page, "Indonesia");
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page).toHaveURL(new RegExp(`/case/${id}/evidence$`));
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  // the sample chat with the second transfer stated as Rp 1.501.000 against its receipt's Rp 1.500.000: one mismatch
  const chat = readFileSync(resolve(__dirname, "../src/lib/chat/__fixtures__/android-id.txt"), "utf8").replace("transfer lagi Rp 1.500.000", "transfer lagi Rp 1.501.000");
  expect(chat).toContain("Rp 1.501.000");
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles([
    { name: "WhatsApp Chat dengan CS Bank Nusantara.txt", mimeType: "text/plain", buffer: Buffer.from(chat) },
    { name: "id-receipt-2.png", mimeType: "image/png", buffer: readFileSync(demo("id-receipt-2.png")) },
  ]);
  const list = page.getByRole("list", { name: "Your files" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByText(/Reading|Getting the receipt reader|Starting the receipt reader/)).toHaveCount(0, { timeout: 90_000 });
  // item 9: the picker appeared waiting for an answer: the app put its question under the header by itself
  const picker = page.locator('[data-victim-picker="required"]');
  await expect(picker).toBeVisible();
  await page.waitForTimeout(900);
  const landed = await page.evaluate(() => {
    const header = document.querySelector("header")!.getBoundingClientRect().bottom;
    const top = document.querySelector("[data-victim-picker]")!.getBoundingClientRect().top;
    return { header: Math.round(header), top: Math.round(top), scrollY: Math.round(window.scrollY) };
  });
  view["id-picker-required-1440"] = landed;
  writeFileSync(VIEW, JSON.stringify(view, null, 2));
  expect(landed.top - landed.header).toBeGreaterThanOrEqual(8);
  expect(landed.top - landed.header).toBeLessThanOrEqual(24);
  await page.screenshot({ path: `${OUT}/${PFX}-id-04-picker-required-1440.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('[data-victim-picker="required"]')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/${PFX}-id-04-picker-required-390.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("radio", { name: "Dewi Lestari" }).check();
  await extract(page, id);
  // item 7: the Indonesian mismatch's two answers on the phone's first screen
  await expect(page.locator('[data-mismatch="amount"]')).toBeVisible();
  await measureMismatch(page, "id-mismatch", ["Rp 1.500.000", "Rp 1.501.000"]);
  await shot(page, "id-08-check-mismatch-1");
});
