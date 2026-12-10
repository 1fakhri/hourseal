// Final pitch frames from PRODUCTION (https://hourseal.vercel.app), one full run per demo country, at 1440x900 and
// 390x844 (viewport frames, plus "-full" full-page frames where a screen scrolls). Also writes flow-raw.json, the
// on-screen text of each frame, for the flow log. Only runs with FINAL=1:
// `FINAL=1 npx playwright test -c pw.final.config.ts e2e/final-screenshots.spec.ts` (a config with no webServer).
// Mind the Gemini free tier (about 20 requests a day per model) and the seal limiter (30 an hour per IP).
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { answerCheck, demoFilesReady, localFile, readStory, slot } from "./helpers/coreLoop";

test.skip(!process.env.FINAL, "set FINAL=1");
test.describe.configure({ mode: "serial" });
test.use({ baseURL: process.env.FINAL_BASE ?? "https://hourseal.vercel.app", timezoneId: "Asia/Kolkata", actionTimeout: 30_000 });

const OUT = resolve(__dirname, "../../pitch/screenshots/final");
const RAW = resolve(OUT, "flow-raw.json");
const raw: Record<string, string> = {};
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

type Opts = { at?: (p: Page) => Promise<void>; full?: boolean; widths?: number[] };
async function shot(page: Page, name: string, { at, full = false, widths = [1440, 390] }: Opts = {}) {
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(700);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (at) {
      await at(page);
      await page.waitForTimeout(350);
    }
    await page.screenshot({ path: `${OUT}/${name}-${w}.png` });
    if (w > 500) raw[name] = (await page.locator("main").first().innerText().catch(() => "")).slice(0, 6000);
    if (full) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${OUT}/${name}-${w}-full.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(RAW, JSON.stringify(raw, null, 2));
}
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - header - 16);
  }, sel);
};

async function startDemo(page: Page, tile: "India" | "Indonesia") {
  await page.goto("/demo");
  const button = page.getByRole("button", { name: new RegExp(`^${tile}: `) });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  raw[`${tile}-tile`] = await button.innerText();
  await button.click();
  await page.waitForURL(/\/case\/[0-9a-f-]{36}\/evidence/, { timeout: 40_000 });
  return page.url().match(/[0-9a-f]{8}-[0-9a-f-]{27}/)![0];
}

async function walk(page: Page, tile: "India" | "Indonesia", t: "in" | "id") {
  const country = t === "in" ? "India" : "Indonesia";
  await page.goto("/");
  await shot(page, `${t}-00-landing`, { full: true });
  await page.goto("/demo");
  await page.waitForTimeout(800);
  await shot(page, `${t}-01-demo-chooser`);
  const id = await startDemo(page, tile);
  await demoFilesReady(page, t === "in" ? 2 : 3);
  const order = page.getByRole("button", { name: /^Day first/ });
  if (await order.count()) await order.click();
  await page.waitForTimeout(500);
  await shot(page, `${t}-02-evidence-files`, { full: true });

  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 25_000 });
  await shot(page, `${t}-03-ai-sees`, { at: under('[aria-labelledby="ai-sees-title"]') });
  raw[`${t}-picker`] = await page.getByText("Who are you in this chat?").first().locator("xpath=ancestor::*[self::fieldset or self::section or self::div][2]").innerText().catch(() => "");
  await shot(page, `${t}-04-picker`, {
    at: async (p) => {
      const rg = p.getByText("Who are you in this chat?").first();
      await rg.scrollIntoViewIfNeeded();
      await p.evaluate(() => window.scrollBy(0, -140));
    },
  });
  await shot(page, `${t}-05-extract-button`, { at: under("#extract-title") });

  // home
  await page.goto(`/case/${id}`);
  await expect(page.locator('[data-clock="hero"]')).toBeVisible();
  await shot(page, `${t}-06-home`, { full: true });

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, t === "in" ? 2 : 3);
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect(page.getByRole("list", { name: "Extraction progress" })).toBeVisible();
  await shot(page, `${t}-07-extracting`, { widths: [1440] });
  await page.waitForURL(new RegExp(`/case/${id}/review$`), { timeout: 150_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible({ timeout: 20_000 });
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[]; suspects: unknown[] }; ms: number } | null;
  raw[`${t}-extraction`] = `provider ${x?.result.provider}, ${x?.ms} ms, payments ${JSON.stringify(x?.result.payments)}, suspects ${JSON.stringify(x?.result.suspects)}`;
  raw[`${t}-busy-notice`] = String(await page.getByText(/The AI is busy/).count());
  console.log(`${t} ${raw[`${t}-extraction`]} busy=${raw[`${t}-busy-notice`]}`);
  await page.waitForTimeout(800);

  // Check beats
  await shot(page, `${t}-08-check-mismatch-1`, { full: true });
  if (t === "in") {
    // one frame for each of the two choices' result: first the chat's amount (shows what choosing wrong looks like) is NOT clicked;
    // the story answer is the receipt's.
  }
  let m = 1;
  for (let i = 0; i < 5; i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.getAttribute("data-beat")) !== "mismatch") break;
    if (m > 1) await shot(page, `${t}-08-check-mismatch-${m}`);
    await open.getByRole("button", { name: /^Use .+ \(receipt\)$/ }).first().click();
    await page.waitForTimeout(600);
    m++;
  }
  await expect(page.locator('section[data-beat="numbers"]')).toBeVisible();
  await shot(page, `${t}-09-check-numbers`, { at: under('section[data-beat="numbers"]'), full: true });
  // the numbers beat: answer "How much did you send here?" with the first choice, then confirm
  const open = page.locator('section[data-state="open"]');
  const asks = open.getByRole("group", { name: "How much did you send here?" });
  const nAsks = await asks.count();
  raw[`${t}-amount-asks`] = String(nAsks);
  if (nAsks) {
    raw[`${t}-amount-ask-text`] = await asks.first().innerText();
    await shot(page, `${t}-09b-check-amount-question`, { at: async (p) => { await asks.first().scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, -200)); } });
    for (let k = 0; k < nAsks; k++) {
      const ask = asks.nth(k);
      await ask.getByRole("button").first().click();
      await expect(ask.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
    }
    await shot(page, `${t}-09c-check-amount-answered`, { at: async (p) => { await asks.first().scrollIntoViewIfNeeded(); await p.evaluate(() => window.scrollBy(0, -200)); } });
  }
  await open.getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(page.locator('section[data-beat="numbers"]')).toHaveAttribute("data-state", "done");
  await page.waitForTimeout(600);

  // suspects ("Who did you pay?")
  await expect(page.locator('section[data-beat="suspects"]')).toBeVisible();
  await shot(page, `${t}-10-check-who-paid`, { at: under('section[data-beat="suspects"]'), full: true });
  // answer like a careful user (helper), then the story beat
  await answerCheckRest(page, t);
  await shot(page, `${t}-11-check-story`, { full: true, at: async (p) => { const s = p.locator('section[data-beat]').last(); await s.scrollIntoViewIfNeeded(); } });
  await shot(page, `${t}-12-check-ready`);

  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await shot(page, `${t}-12b-report-top`, { full: true });
  await shot(page, `${t}-12c-story-card`, { at: async (p) => p.getByRole("region", { name: "Read this before it goes in your report" }).scrollIntoViewIfNeeded() });
  raw[`${t}-story-card`] = await page.getByRole("region", { name: "Read this before it goes in your report" }).innerText();
  await readStory(page);
  await shot(page, `${t}-13-report`, { full: true });
  if (t === "id") {
    await shot(page, `${t}-14-iasc-forms`, { at: under("#iasc-forms-title") });
    await shot(page, `${t}-15-iasc-chronology`, { at: async (p) => p.getByText("Kronologi Kejadian", { exact: false }).first().scrollIntoViewIfNeeded() });
  } else {
    await shot(page, `${t}-14-report-portal`, { at: async (p) => p.getByText("National Cyber Crime Reporting Portal").first().scrollIntoViewIfNeeded() });
    await shot(page, `${t}-15-bank-letter`, { at: async (p) => p.getByText("The Branch Manager", { exact: false }).first().scrollIntoViewIfNeeded() });
  }
  if (t === "id") return { id, verifySlug: null as string | null, files: null };

  // seal
  await page.getByRole("button", { name: "Seal my evidence pack" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("list", { name: "Sealing progress" })).toBeVisible();
  await shot(page, `${t}-16-sealing`, { widths: [1440] });
  await expect(page.getByTestId("pack-tsa-time")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("pack-verify-link")).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, `${t}-17-sealed`, { full: true });
  await shot(page, `${t}-18-pack-verify-link`, { at: under('[data-testid="pack-verify-link"]') });
  raw[`${t}-tsa`] = await page.getByTestId("pack-tsa-time").innerText();
  // the visible link is shortened ("hourseal.vercel.app/verify/nPslHl…"); its title holds the whole URL
  raw[`${t}-verify-link`] = (await page.getByTestId("pack-verify-link").getAttribute("title")) ?? "";
  const files = { chat: await localFile(page, id, "in-chat.zip"), receipt: await localFile(page, id, "in-receipt.png") };
  const verifySlug = raw[`${t}-verify-link`].match(/verify\/([A-Za-z0-9_-]+)/)![1];
  return { id, verifySlug, files };
}

async function answerCheckRest(page: Page, t: string) {
  const primary = page.getByRole("button", { name: "Everything's right: make my report" });
  for (let i = 0; i < 30 && !(await primary.isEnabled()); i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.count()) !== 1) break;
    const beat = await open.getAttribute("data-beat");
    if (beat !== "suspects") break;
    const names = open.locator("[data-ai-names]").getByRole("button", { name: /^(None of these is|The others aren't) the scammer's$/ });
    const ask = open.locator('[data-suspect][data-choice="none"]').filter({ hasText: "Check this" });
    if (await names.count()) {
      await shot(page, `${t}-10b-ai-names`, { widths: [1440], at: async (p) => { await open.locator("[data-ai-names]").scrollIntoViewIfNeeded(); } }).catch(() => {});
      await names.click();
      await expect(open.locator('[data-ai-names] [data-choice="none"]')).toHaveCount(0);
    } else if (await ask.count()) {
      const row = ask.first();
      const key = await row.getAttribute("data-suspect");
      const caseLike = (await row.getByText("This may be a case number").count()) > 0;
      raw[`suspect-${key}`] = (caseLike ? "case-number row: " : "row: ") + (await row.innerText());
      await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
      await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`)).toHaveCount(0);
    } else {
      await open.getByRole("button", { name: "Yes, these are the scammer's" }).click();
      await expect(page.locator('[data-suspect][data-choice="none"]')).toHaveCount(0);
    }
    await page.waitForTimeout(400);
  }
  // remaining beats (story / anything else open) are left for the frames; the final button must be enabled
  await expect(primary).toBeEnabled({ timeout: 20_000 });
}

test("final frames: India", async ({ page }) => {
  test.setTimeout(900_000);
  const r = await walk(page, "India", "in");
  await page.goto(`/verify/${r.verifySlug}`);
  await expect(page.getByTestId("pack-title")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 30_000 });
  await shot(page, "in-19-verify-start", { full: true });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const f = r.files!;
  await page.getByLabel("Choose files to check").setInputFiles([
    { name: "in-chat.zip", mimeType: "application/zip", buffer: f.chat.buffer },
    { name: "in-receipt.png", mimeType: "image/png", buffer: f.receipt.buffer },
  ]);
  await expect(page.getByTestId("verdict")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  raw["in-verdict-green"] = await page.getByTestId("verdict").innerText();
  await shot(page, "in-20-verify-green", { full: true, at: under('[data-testid="verdict"]') });
  // red: one file changed by a byte
  await page.goto(`/verify/${r.verifySlug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const edited = Buffer.from(f.receipt.buffer);
  edited[edited.length - 1] ^= 1;
  await page.getByLabel("Choose files to check").setInputFiles([
    { name: "in-chat.zip", mimeType: "application/zip", buffer: f.chat.buffer },
    { name: "in-receipt.png", mimeType: "image/png", buffer: edited },
  ]);
  await expect(page.getByTestId("verdict")).toContainText("1 file is different", { timeout: 20_000 });
  await page.waitForTimeout(800);
  raw["in-verdict-red"] = await page.getByTestId("verdict").innerText();
  await shot(page, "in-21-verify-red", { full: true, at: under('[data-testid="verdict"]') });
  writeFileSync(RAW, JSON.stringify(raw, null, 2));
});

test("final frames: Indonesia", async ({ page }) => {
  test.setTimeout(900_000);
  await walk(page, "Indonesia", "id");
});
