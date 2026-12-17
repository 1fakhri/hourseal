// The v3 side-by-side captures (plan-v3 "Acceptance procedure" step 5): each task's screens at 1440x900 and 390x844,
// the viewport and the full page, into pitch/screenshots/v3-check/<task>/. scripts/v3-compare.mjs then sets each beside
// its mockup. Run: V3SHOTS=1 V3_TASK=t1-shell npx playwright test -c playwright.local.config.ts e2e/v3-shots.spec.ts --workers=1
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { expect, test, type Page } from "@playwright/test";
import { actionBar, answerCheck, checkPage, cleanupCoreCases, demoFilesReady, extract, pickMismatchSide, readStory, seal, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, ownSession, seedCases } from "./helpers/cases";
import { SAMPLE_VERIFY_ID } from "../src/lib/sample";

export type V3Task = "t1-shell" | "t2-landing" | "t3-public" | "t4-home-evidence" | "t5-check" | "t6-report" | "t7-seal" | "t8-verify" | "t9a-polish" | "t9-final";
type Screen = { name: string; go: (page: Page) => Promise<void> };

/** The India sample case, opened once per run (one page) and shared by the screens that need it. */
let caseId: string | undefined;
async function indiaCase(page: Page): Promise<string> {
  if (!caseId) {
    caseId = await startDemo(page, "India");
    await demoFilesReady(page, 2);
  }
  return caseId;
}
/** The Indonesia sample case, the same way (the case home's IASC panel). */
let idCaseId: string | undefined;
async function idCase(page: Page): Promise<string> {
  if (!idCaseId) {
    idCaseId = await startDemo(page, "Indonesia");
    await demoFilesReady(page, 3);
  }
  return idCaseId;
}
/** A sample case with its details extracted (Check needs them), once per run. */
const extracted = new Set<string>();
async function checked(page: Page, open: (page: Page) => Promise<string>): Promise<string> {
  const id = await open(page);
  if (!extracted.has(id)) {
    await page.goto(`/case/${id}/evidence`);
    await demoFilesReady(page, id === caseId ? 2 : 3);
    await extract(page, id);
    extracted.add(id);
  }
  return id;
}
/** The India case's differences answered with the receipt's side (as the numbers mockup shows), then `q`. */
async function checkAt(page: Page, q: "mismatch" | "numbers" | "who") {
  const id = await checked(page, indiaCase);
  if (q !== "mismatch") {
    await page.goto(`/case/${id}/review?q=mismatch`);
    for (let i = 0; i < 4 && (await checkPage(page)) === "mismatch"; i++) await pickMismatchSide(page, "receipt");
    if (q === "who") await actionBar(page).getByRole("button", { name: "Yes, these match my receipt" }).click();
  }
  await page.goto(`/case/${id}/review?q=${q}`);
  await expect(page.locator("main section[data-beat]:visible")).toHaveCount(1);
}

/** A sample case's report with its story read (as report-in.html and report-id.html show it), once per run. */
const reported = new Set<string>();
async function reportAt(page: Page, country: "in" | "id") {
  const id = await checked(page, country === "in" ? indiaCase : idCase);
  if (!reported.has(id)) {
    await page.goto(`/case/${id}/review`);
    await answerCheck(page);
    await actionBar(page).getByRole("button", { name: "Make my report" }).click();
    await page.waitForURL(new RegExp(`/case/${id}/report$`));
    await readStory(page, country);
    reported.add(id);
  } else await page.goto(`/case/${id}/report`);
  await expect(page.locator("#story.story-read")).toBeVisible({ timeout: 20_000 });
  // the IASC transfer proofs are made smaller on the device first
  if (country === "id") await expect(page.getByRole("link", { name: "Download image for IASC" }).first()).toBeVisible({ timeout: 20_000 });
  // the mockups show the report from its top (reading the story leaves the page scrolled to it)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  return id;
}

/**
 * The one local seal of the t7 shots: the India sample case's report sealed with its /api/seal request held, so the
 * sealing page stays on screen for both widths; `sealedNow` lets the request go on and waits for the sealed page.
 */
let sealHeld: { release: () => void; id: string } | undefined;
async function sealingNow(page: Page) {
  if (!sealHeld) {
    const id = await reportAt(page, "in");
    let release = () => {};
    const go = new Promise<void>((r) => (release = r));
    await page.route("**/api/seal", async (route) => {
      await go;
      await route.continue().catch(() => {});
    });
    sealHeld = { release, id };
    await actionBar(page).getByRole("button", { name: "Seal my evidence pack" }).click();
    await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  }
  await expect(page.getByRole("list", { name: "Sealing progress" }).locator("li").nth(1)).toHaveClass(/(^|\s)now(\s|$)/, { timeout: 20_000 });
  // about two thirds of the marks pressed, as sealing.html draws it (41 of 64)
  await expect.poll(() => page.locator('main svg[viewBox="-52 -52 104 104"] line[opacity="1"]').count(), { timeout: 10_000 }).toBeGreaterThanOrEqual(41);
}
async function sealedNow(page: Page) {
  if (!sealHeld) throw new Error("the sealing shot comes first");
  sealHeld.release();
  await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}

/**
 * The one local seal of the t8 shots: the India sample case sealed, then its sealed files downloaded from the pack page
 * ("Download the sealed files", as sealed-download.spec does). The verify screens drop them: as they are (green), or
 * the receipt with one byte changed beside the unchanged chat (red, as verify-red.html shows it).
 */
type Dropped = { name: string; mimeType: string; buffer: Buffer };
let verifyPack: { slug: string; receipt: Dropped; chat: Dropped } | undefined;
async function verifyAt(page: Page, state: "empty" | "green" | "red") {
  if (!verifyPack) {
    let slug: string;
    if (sealHeld) {
      // t9-final: the t7 shots already sealed this case; its pack is reused (one local seal for the whole run)
      await page.goto(`/case/${sealHeld.id}/pack`);
      await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 60_000 });
      const href = await page.getByTestId("pack-verify-link").filter({ visible: true }).first().getAttribute("href");
      slug = /\/verify\/([^/?#]+)/.exec(href ?? "")![1];
    } else {
      const id = await reportAt(page, "in");
      slug = (await seal(page, id)).public_slug;
      await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 60_000 });
    }
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download the sealed files" }).click()]);
    const zip = await JSZip.loadAsync(readFileSync((await dl.path())!));
    const entry = async (name: string, mimeType: string) => ({ name, mimeType, buffer: Buffer.from(await zip.file(name)!.async("uint8array")) });
    verifyPack = { slug, receipt: await entry("receipt-1.png", "image/png"), chat: await entry("chat-export-1.zip", "application/zip") };
  }
  const { slug, receipt, chat } = verifyPack;
  await page.goto(`/verify/${slug}`);
  await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  if (state === "empty") return;
  const input = page.getByLabel("Choose files to check");
  if (state === "green") {
    await input.setInputFiles([receipt, chat]);
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "unchanged", { timeout: 20_000 });
  } else {
    const edited = Buffer.from(receipt.buffer);
    const at = Math.floor(edited.length / 2);
    edited[at] = edited[at] ^ 0xff;
    await input.setInputFiles([
      { name: "in-receipt.png", mimeType: "image/png", buffer: edited },
      { ...chat, name: "in-chat.zip" },
    ]);
    await expect(page.getByTestId("verdict")).toHaveAttribute("data-verdict", "different", { timeout: 20_000 });
  }
  // a drop brings the verdict into view; the mockups show the page from its top
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}

/** "What the AI sees" once its labels are all in (the morph runs as it comes into view). */
async function aiSeesDone(page: Page) {
  const region = page.getByRole("region", { name: "What the AI sees" });
  await region.scrollIntoViewIfNeeded();
  await expect(region).toHaveAttribute("data-state", "done", { timeout: 20_000 });
}

const SCREENS: Record<V3Task, Screen[]> = {
  "t1-shell": [
    {
      name: "case-home",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}`);
        await expect(page.locator('[data-clock="hero"]')).toBeVisible();
      },
    },
    {
      name: "evidence",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}/evidence`);
        await demoFilesReady(page, 2);
      },
    },
  ],
  "t2-landing": [
    {
      name: "landing",
      go: async (page) => {
        await page.goto("/");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        // every product shot fades in on entering the viewport: scroll it all in once, for the full-page capture
        await page.evaluate(async () => {
          for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
            window.scrollTo({ top: y, behavior: "instant" });
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          }
          window.scrollTo({ top: 0, behavior: "instant" });
        });
        await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
      },
    },
  ],
  // the empty list first: "cases" seeds two sample cases into this page's IndexedDB
  "t3-public": [
    {
      name: "demo",
      go: async (page) => {
        await page.goto("/demo");
        await expect(page.getByRole("button", { name: /Start this case$/ }).first()).toBeEnabled({ timeout: 20_000 });
      },
    },
    {
      name: "start",
      go: async (page) => {
        await page.goto("/start");
        await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
      },
    },
    {
      name: "cases-empty",
      go: async (page) => {
        await page.goto("/cases");
        await expect(page.getByText("No cases yet.")).toBeVisible();
      },
    },
    {
      name: "cases",
      go: async (page) => {
        await page.goto("/cases");
        await seedCases(page);
        await page.reload();
        await expect(page.getByRole("button", { name: /^Delete this case/ }).first()).toBeVisible();
      },
    },
  ],
  "t4-home-evidence": [
    {
      name: "case-home",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}`);
        await expect(page.locator(".dial-c b")).toHaveText(/^\d{1,2}:\d{2}$/);
      },
    },
    {
      name: "case-home-id",
      go: async (page) => {
        const id = await idCase(page);
        await page.goto(`/case/${id}`);
        await expect(page.locator(".dial-c b")).toHaveText(/^\d{1,2}:\d{2}$/);
      },
    },
    {
      name: "evidence",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}/evidence`);
        await demoFilesReady(page, 2);
        await aiSeesDone(page);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      },
    },
    {
      // a new sample case while its files are still on the way: the status line in place of the list
      name: "evidence-loading",
      go: async (page) => {
        // every sample file held back, so the status line stands alone (the receipt alone would list it)
        await page.route("**/demo/in-*", async (r) => {
          await new Promise((res) => setTimeout(res, 8_000));
          await r.continue().catch(() => {});
        });
        await startDemo(page, "India");
        await expect(page.getByRole("status").filter({ hasText: "Adding the sample chat and receipts to this case…" })).toBeVisible();
        // no unroute here: it waits for the held requests, and the files would be listed before the capture
      },
    },
    {
      name: "evidence-ai",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}/evidence`);
        await demoFilesReady(page, 2);
        await aiSeesDone(page);
        await page.getByRole("region", { name: "What the AI sees" }).evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
      },
    },
  ],
  "t5-check": [
    { name: "check-mismatch", go: (page) => checkAt(page, "mismatch") },
    { name: "check-numbers", go: (page) => checkAt(page, "numbers") },
    { name: "check-who", go: (page) => checkAt(page, "who") },
    {
      name: "check-id-numbers",
      go: async (page) => {
        const id = await checked(page, idCase);
        await page.goto(`/case/${id}/review?q=numbers`);
        await expect(page.locator('main section[data-beat="numbers"]:visible')).toHaveCount(1);
      },
    },
  ],
  "t6-report": [
    { name: "report-in", go: async (page) => void (await reportAt(page, "in")) },
    { name: "report-id", go: async (page) => void (await reportAt(page, "id")) },
    {
      name: "report-in-letter",
      go: async (page) => {
        await reportAt(page, "in");
        await page.locator("#letter").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
      },
    },
    {
      name: "report-id-form2",
      go: async (page) => {
        await reportAt(page, "id");
        await page.getByRole("tab").nth(1).click();
        await expect(page.getByRole("tabpanel").getByText("0231847562").first()).toBeVisible();
      },
    },
  ],
  // one local seal: held for both sealing shots, then let go for the sealed ones
  "t7-seal": [
    { name: "sealing", go: sealingNow },
    { name: "sealed", go: sealedNow },
  ],
  // one local seal: the India sample case's pack, its sealed files dropped as they are and with one byte changed
  "t8-verify": [
    { name: "verify-empty", go: (page) => verifyAt(page, "empty") },
    { name: "verify-green", go: (page) => verifyAt(page, "green") },
    { name: "verify-red", go: (page) => verifyAt(page, "red") },
  ],
  // no seal: the screens Task 9a touched (the rail's one bar, the phone's step line, the shared rules moved out of
  // globals.css) and the sample case's verify page with its two files to download
  "t9a-polish": [
    {
      name: "case-home",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}`);
        await expect(page.locator('[data-clock="hero"]')).toBeVisible();
      },
    },
    {
      name: "evidence",
      go: async (page) => {
        const id = await indiaCase(page);
        await page.goto(`/case/${id}/evidence`);
        await demoFilesReady(page, 2);
        await aiSeesDone(page);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      },
    },
    { name: "check-mismatch", go: (page) => checkAt(page, "mismatch") },
    { name: "check-numbers", go: (page) => checkAt(page, "numbers") },
    { name: "report-in", go: async (page) => void (await reportAt(page, "in")) },
    {
      name: "verify-empty",
      go: async (page) => {
        await page.goto(`/verify/${SAMPLE_VERIFY_ID}`);
        await expect(page.getByTestId("stamp")).toHaveText("Confirmed", { timeout: 20_000 });
        await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
      },
    },
  ],
  "t9-final": [],
};
// the final check: every screen of Tasks 2 to 8 once (a name shot by two tasks keeps its later version), in order;
// the t7 seal is the run's only one (the t8 verify screens reuse its pack)
SCREENS["t9-final"] = [
  ...new Map(
    (["t2-landing", "t3-public", "t4-home-evidence", "t5-check", "t6-report", "t7-seal", "t8-verify"] as const).flatMap((t) => SCREENS[t]).map((s) => [s.name, s] as const),
  ).values(),
];

const task = process.env.V3_TASK as V3Task | undefined;
test.skip(process.env.V3SHOTS !== "1" || !task, "set V3SHOTS=1 and V3_TASK");
test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const out = resolve(__dirname, "../../pitch/screenshots/v3-check", task ?? "none");

/** The page at rest: the pointer off it, fonts loaded and every running animation finished (not the clock's tick). */
async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
  });
  await page.waitForTimeout(300);
}

// one page for the whole task: the sample case lives in this browser context's IndexedDB
test(`${task}: v3 shots`, async ({ page }) => {
  const screens = task ? (SCREENS[task] ?? []) : [];
  test.setTimeout(120_000 + screens.length * 90_000);
  mkdirSync(out, { recursive: true });
  for (const screen of screens)
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await screen.go(page);
      await settle(page);
      await page.screenshot({ path: resolve(out, `${screen.name}-${w}.png`) });
      await page.screenshot({ path: resolve(out, `${screen.name}-${w}-full.png`), fullPage: true });
    }
});
