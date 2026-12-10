// Final pitch frames from PRODUCTION (https://hourseal.vercel.app), one full run per demo country, at 1440x900 and
// 390x844 (viewport frames, plus "-full" full-page frames where a screen scrolls). Also writes flow-raw.json, the
// on-screen text of each frame, for the flow log. Only runs with FINAL=1, one worker, with a config that has no
// webServer (production is captured, never a local server):
// `FINAL=1 npx playwright test -c pw.final.config.ts e2e/final-screenshots.spec.ts --workers=1` (`-g India|Indonesia`
// runs one country). Mind the Gemini free tier (about 20 requests a day per model: one extraction per country per run)
// and the seal limiter (10 per session, 30 an hour per IP: one seal per country per run).
// What the app shows is recorded, not enforced: checks on the app's content are soft (expect.soft), so one finding
// never costs the rest of a run (and its Gemini extraction). Only the walk's own navigation is hard.
// Screens as of U4/U5: the phone mismatch answers sit under the sentence; amount choices say where they come from
// ([data-choice-from]); who-paid buttons stay neutral until tapped; the demo picker is already answered and is framed
// under the header ([data-victim-picker]); "Paid to" is the receipt's payee; Indonesian forms are in Bahasa Indonesia;
// a masked own account asks for the full number; the sealed screen shows the whole verify URL with Copy.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { demoFilesReady, readStory, slot } from "./helpers/coreLoop";

test.skip(!process.env.FINAL, "set FINAL=1");
test.describe.configure({ mode: "serial" });
test.use({ baseURL: process.env.FINAL_BASE ?? "https://hourseal.vercel.app", timezoneId: "Asia/Kolkata", actionTimeout: 30_000 });

const OUT = resolve(__dirname, "../../pitch/screenshots/final");
const RAW = resolve(OUT, "flow-raw.json");
// one country per invocation keeps the other's text
const raw: Record<string, string> = existsSync(RAW) ? JSON.parse(readFileSync(RAW, "utf8")) : {};
const save = () => writeFileSync(RAW, JSON.stringify(raw, null, 2));
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

type Opts = { at?: (p: Page) => Promise<void>; full?: boolean; widths?: number[] };
async function shot(page: Page, name: string, { at, full = false, widths = [1440, 390] }: Opts = {}) {
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.waitForTimeout(700);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    if (at) {
      await at(page);
      await page.waitForTimeout(400);
    }
    await page.screenshot({ path: `${OUT}/${name}-${w}.png` });
    if (w > 500) raw[name] = (await page.locator("main").first().innerText().catch(() => "")).slice(0, 8000);
    if (full) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.screenshot({ path: `${OUT}/${name}-${w}-full.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  save();
}
/** `sel`'s top 16 px under the sticky header (as the app lands the picker, U4 item 9). */
const under = (sel: string) => async (page: Page) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - header - 16, behavior: "instant" });
  }, sel);
};
const near = (text: string, lift = 0) => async (page: Page) => {
  await page.getByText(text, { exact: false }).first().scrollIntoViewIfNeeded();
  if (lift) await page.evaluate((y) => window.scrollBy({ top: -y, behavior: "instant" }), lift);
};

/** On the phone's first screen (no scroll): the open mismatch's visible "Use ..." buttons. */
async function mismatchAnswersAt390(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const m = await page.evaluate(() => {
    const vh = window.innerHeight;
    const box = document.querySelector("[data-mismatch]");
    const uses = box ? [...box.querySelectorAll("button")].filter((b) => /^Use /.test(b.textContent ?? "") && b.checkVisibility()) : [];
    return uses.map((b) => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), inView: r.top >= 0 && r.bottom <= vh };
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  return m;
}

/** Every file of this case as stored on the device (the demo's files are made in the browser), for setInputFiles. */
async function caseFiles(page: Page, id: string) {
  const all = await page.evaluate(
    (caseId) =>
      new Promise<Array<{ name: string; b64: string }>>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const get = req.result.transaction("files").objectStore("files").index("caseId").getAll(caseId);
          get.onsuccess = async () => {
            const out: Array<{ name: string; b64: string }> = [];
            for (const f of get.result as Array<{ name: string; blob: Blob }>) {
              const bytes = new Uint8Array(await f.blob.arrayBuffer());
              let bin = "";
              for (const x of bytes) bin += String.fromCharCode(x);
              out.push({ name: f.name, b64: btoa(bin) });
            }
            res(out);
          };
          get.onerror = () => rej(get.error);
        };
      }),
    id,
  );
  return all.map((f) => ({
    name: f.name,
    mimeType: f.name.endsWith(".zip") ? "application/zip" : f.name.endsWith(".txt") ? "text/plain" : "image/png",
    buffer: Buffer.from(f.b64, "base64"),
  }));
}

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
  const nFiles = t === "in" ? 2 : 3;
  await page.goto("/");
  await shot(page, `${t}-00-landing`, { full: true });
  await page.goto("/demo");
  await page.waitForTimeout(800);
  await shot(page, `${t}-01-demo-chooser`);
  const id = await startDemo(page, tile);
  await demoFilesReady(page, nFiles);
  raw[`${t}-day-first-asked`] = String(await page.getByRole("button", { name: /^Day first/ }).count());
  await page.waitForTimeout(500);
  await shot(page, `${t}-02-evidence-files`, { full: true });

  const panel = page.getByRole("region", { name: "What the AI sees" });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel).toHaveAttribute("data-state", "done", { timeout: 25_000 });
  await shot(page, `${t}-03-ai-sees`, { at: under('[aria-labelledby="ai-sees-title"]') });
  // the demo's picker starts on the demo's victim (initialVictim): recorded as found, never clicked
  const picker = page.locator("[data-victim-picker]").first();
  raw[`${t}-picker-state`] = (await picker.getAttribute("data-victim-picker")) ?? "";
  raw[`${t}-picker`] = await picker.innerText().catch(() => "");
  raw[`${t}-picker-checked`] = String(
    await page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('[data-victim-picker] input[type="radio"]')].find((r) => r.checked)?.closest("label")?.innerText ?? "none"),
  );
  await shot(page, `${t}-04-picker`, { at: under("[data-victim-picker]") });
  await shot(page, `${t}-05-extract-button`, { at: under("#extract-title") });

  // home
  await page.goto(`/case/${id}`);
  await expect(page.locator('[data-clock="hero"]')).toBeVisible();
  await shot(page, `${t}-06-home`, { full: true });

  await page.goto(`/case/${id}/evidence`);
  await demoFilesReady(page, nFiles);
  await page.getByRole("button", { name: "Extract the details" }).click();
  await expect(page.getByRole("list", { name: "Extraction progress" })).toBeVisible();
  await shot(page, `${t}-07-extracting`, { widths: [1440] });
  await page.waitForURL(new RegExp(`/case/${id}/review$`), { timeout: 150_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found" })).toBeVisible({ timeout: 20_000 });
  const x = (await slot(page, id, "extraction")) as { result: { provider: string; payments: unknown[]; suspects: unknown[] }; ms: number } | null;
  raw[`${t}-provider`] = String(x?.result.provider);
  raw[`${t}-extraction`] = `provider ${x?.result.provider}, ${x?.ms} ms, payments ${JSON.stringify(x?.result.payments)}, suspects ${JSON.stringify(x?.result.suspects)}`;
  raw[`${t}-busy-notice`] = String(await page.getByText(/The AI is busy/).count());
  console.log(`${t} provider ${x?.result.provider} ${x?.ms} ms busy=${raw[`${t}-busy-notice`]}`);
  save();
  await page.waitForTimeout(800);

  // Check: the first beat (India: the receipt-vs-chat mismatch; Indonesia: the numbers)
  raw[`${t}-first-beat`] = (await page.locator('section[data-state="open"]').getAttribute("data-beat")) ?? "";
  if (raw[`${t}-first-beat`] === "mismatch") raw[`${t}-mismatch-answers-390`] = JSON.stringify(await mismatchAnswersAt390(page));
  await shot(page, `${t}-08-check-mismatch-1`, { full: true });
  let m = 1;
  for (let i = 0; i < 5; i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.getAttribute("data-beat")) !== "mismatch") break;
    if (m > 1) await shot(page, `${t}-08-check-mismatch-${m}`);
    await open.getByRole("button", { name: /^Use .+ \(receipt\)$/ }).first().click();
    await page.waitForTimeout(600);
    if (m === 1) await shot(page, `${t}-08b-check-mismatch-answered`, { at: under("section[data-beat]") });
    m++;
  }
  raw[`${t}-mismatches`] = String(m - 1);
  await expect(page.locator('section[data-beat="numbers"]')).toBeVisible();
  await shot(page, `${t}-09-check-numbers`, { at: under('section[data-beat="numbers"]'), full: true });
  // the numbers beat: answer "How much did you send here?" with the first choice (the receipt's), then confirm
  const open = page.locator('section[data-state="open"]');
  const asks = open.getByRole("group", { name: "How much did you send here?" });
  const nAsks = await asks.count();
  raw[`${t}-amount-asks`] = String(nAsks);
  if (nAsks) {
    raw[`${t}-amount-ask-text`] = await asks.first().innerText();
    raw[`${t}-amount-choice-from`] = JSON.stringify(await asks.first().locator("[data-choice-from]").allInnerTexts());
    const toAsk = async (p: Page) => {
      await asks.first().scrollIntoViewIfNeeded();
      await p.evaluate(() => window.scrollBy({ top: -200, behavior: "instant" }));
    };
    await shot(page, `${t}-09b-check-amount-question`, { at: toAsk });
    for (let k = 0; k < nAsks; k++) {
      const ask = asks.nth(k);
      if (await ask.locator('button[aria-pressed="true"]').count()) continue;
      await ask.getByRole("button").first().click();
      await expect(ask.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
    }
    await shot(page, `${t}-09c-check-amount-answered`, { at: toAsk });
  }
  await open.getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(page.locator('section[data-beat="numbers"]')).toHaveAttribute("data-state", "done");
  await page.waitForTimeout(600);

  // who did you pay?
  await expect(page.locator('section[data-beat="suspects"]')).toBeVisible();
  await shot(page, `${t}-10-check-who-paid`, { at: under('section[data-beat="suspects"]'), full: true });
  await answerWhoPaid(page, t);
  await shot(page, `${t}-11-check-done`, { full: true, at: async (p) => p.locator("section[data-beat]").last().scrollIntoViewIfNeeded() });
  await shot(page, `${t}-12-check-ready`);

  await page.getByRole("button", { name: "Everything's right: make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();
  await shot(page, `${t}-12b-report-top`, { full: true });
  const story = page.getByRole("region", { name: "Read this before it goes in your report" });
  await shot(page, `${t}-12c-story-card`, { at: async () => story.scrollIntoViewIfNeeded() });
  raw[`${t}-story-card`] = await story.innerText();
  await readStory(page, t);
  raw[`${t}-story-card-after`] = await story.innerText();
  await shot(page, `${t}-13-report`, { full: true });
  if (t === "in") {
    const line = page.getByText("I paid to UPI ID", { exact: false }).first();
    raw["in-1930-paid-to"] = await line.innerText();
    expect.soft(raw["in-1930-paid-to"], "1930 line: the receipt's payee").toMatch(/secure\.helpdesk\.mh@okaxis/);
    raw["in-1930-card"] = await page.getByRole("region", { name: "Say this first" }).innerText().catch(() => "");
    await shot(page, `${t}-13b-report-1930`, { at: near("Say this first") });
    await shot(page, `${t}-14-report-portal`, { at: near("Paid to (account number / UPI ID)", 120) });
    await shot(page, `${t}-15-bank-letter`, { at: near("The Branch Manager") });
  } else {
    await shot(page, `${t}-14-iasc-forms`, { at: under("#iasc-forms-title") });
    await shot(page, `${t}-14b-data-korban`, { at: near("Step 2: Data Korban") });
    raw["id-masked-hint"] = String(await page.getByText("Type your full account number", { exact: false }).count());
    await shot(page, `${t}-14c-masked-account`, { at: near("Type your full account number", 260) });
    await shot(page, `${t}-15-iasc-chronology`, { at: near("Kronologi Kejadian (Chronology, with times)") });
    const holder = page.getByText("Nama pemilik rekening tujuan", { exact: false }).first();
    raw["id-holder-line"] = await holder.innerText().catch(() => "");
    expect.soft(raw["id-holder-line"], "no chat display name as an account holder").not.toContain("CS Bank Nusantara");
    await shot(page, `${t}-16-police-letter`, { at: near("Nama pemilik rekening tujuan", 200) });
  }
  expect.soft(await page.getByText("We didn't find this", { exact: false }).count(), `${t}: "We didn't find this" on the report`).toBe(0);
  save();

  // seal (one per country)
  const files = await caseFiles(page, id);
  raw[`${t}-files`] = files.map((f) => `${f.name} (${f.buffer.length} B)`).join(", ");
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
  // the visible link is the whole URL (U4 item 10), with Copy beside it
  raw[`${t}-verify-link-text`] = await page.getByTestId("pack-verify-link").innerText();
  raw[`${t}-verify-link`] = (await page.getByTestId("pack-verify-link").getAttribute("title")) ?? raw[`${t}-verify-link-text`];
  expect.soft(raw[`${t}-verify-link-text`].trim(), "the whole verify URL on screen").toMatch(/^https:\/\/hourseal\.vercel\.app\/verify\/[A-Za-z0-9_-]{22}$/);
  await expect.soft(page.getByRole("button", { name: "Copy verify link" })).toBeVisible();
  raw[`${t}-seal-url`] = page.url();
  save();
  const verifySlug = raw[`${t}-verify-link`].match(/verify\/([A-Za-z0-9_-]+)/)![1];
  return { id, verifySlug, files };
}

async function answerWhoPaid(page: Page, t: string) {
  const primary = page.getByRole("button", { name: "Everything's right: make my report" });
  for (let i = 0; i < 30 && !(await primary.isEnabled()); i++) {
    const open = page.locator('section[data-state="open"]');
    if ((await open.count()) !== 1) break;
    if ((await open.getAttribute("data-beat")) !== "suspects") break;
    const names = open.locator("[data-ai-names]").getByRole("button", { name: /^(None of these is|The others aren't) the scammer's$/ });
    const ask = open.locator('[data-suspect][data-choice="none"]').filter({ hasText: "Check this" });
    if (await names.count()) {
      await shot(page, `${t}-10b-ai-names`, { widths: [1440], at: async () => open.locator("[data-ai-names]").scrollIntoViewIfNeeded() });
      raw[`${t}-ai-names`] = await open.locator("[data-ai-names]").innerText();
      await names.click();
      await expect(open.locator('[data-ai-names] [data-choice="none"]')).toHaveCount(0);
    } else if (await ask.count()) {
      const row = ask.first();
      const key = await row.getAttribute("data-suspect");
      const caseLike = (await row.getByText("This may be a case number").count()) > 0;
      raw[`${t}-suspect-${key}`] = (caseLike ? "case-number row: " : "row: ") + (await row.innerText());
      await row.getByRole("button", { name: caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
      await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`)).toHaveCount(0);
    } else {
      raw[`${t}-suspects-group`] = await open.innerText();
      await open.getByRole("button", { name: "Yes, these are the scammer's" }).click();
      await expect(page.locator('[data-suspect][data-choice="none"]')).toHaveCount(0);
    }
    await page.waitForTimeout(400);
  }
  await expect(primary).toBeEnabled({ timeout: 20_000 });
}

/** The verify page: before any drop, the sealed files (green), and for India one file changed by a byte (red). */
async function verify(page: Page, t: "in" | "id", slug: string, files: Awaited<ReturnType<typeof caseFiles>>) {
  await page.goto(`/verify/${slug}`);
  await expect(page.getByTestId("pack-title")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 30_000 });
  await shot(page, `${t}-19-verify-start`, { full: true });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
  await expect(page.getByTestId("verdict")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  raw[`${t}-verdict-green`] = await page.getByTestId("verdict").innerText();
  await shot(page, `${t}-20-verify-green`, { full: true, at: under('[data-testid="verdict"]') });
  if (t !== "in") return;
  await page.goto(`/verify/${slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const edited = files.map((f) => {
    if (!f.name.endsWith(".png")) return f;
    const buffer = Buffer.from(f.buffer);
    buffer[buffer.length - 1] ^= 1;
    return { ...f, buffer };
  });
  await page.getByLabel("Choose files to check").setInputFiles(edited);
  await expect(page.getByTestId("verdict")).toContainText("1 file is different", { timeout: 20_000 });
  await page.waitForTimeout(800);
  raw[`${t}-verdict-red`] = await page.getByTestId("verdict").innerText();
  await shot(page, `${t}-21-verify-red`, { full: true, at: under('[data-testid="verdict"]') });
}

test("final frames: India", async ({ page }) => {
  test.setTimeout(900_000);
  const r = await walk(page, "India", "in");
  await verify(page, "in", r.verifySlug, r.files);
});

test("final frames: Indonesia", async ({ page }) => {
  test.setTimeout(900_000);
  const r = await walk(page, "Indonesia", "id");
  await verify(page, "id", r.verifySlug, r.files);
});
