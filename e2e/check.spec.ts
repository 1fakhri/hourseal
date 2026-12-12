// The Check screen's first view (R3 review, Important 1 and 2), on the production build: the first question and its
// answers fit the first screen, and the receipt's ringed value reads at 15 px or more. With the AI-busy line (the
// local server has no working AI key, so the rules fill the case) and without it (the stored extraction marked as an
// AI one, as a live run stores it).
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, demoFilesReady, extract, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

/** Thresholds. 1440x900: the first answer and Continue on the first screen without the AI-busy line; with it, the first
 * answer on the first screen and Continue at most one short scroll (120 px) below the fold. 390x844: the first answer
 * on the first screen. The ringed receipt value: its em on screen at least 15 px at both widths. */
const DESK = { w: 1440, h: 900, shortScroll: 120 };
const PHONE = { w: 390, h: 844 };
const MIN_RING_EM = 15;

async function measure(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  return page.evaluate(() => {
    const q = document.querySelector("section[data-beat=\"mismatch\"] [data-mismatch]")!;
    const cont = [...q.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Continue")!;
    const radio = q.querySelector(".choice")!;
    // the ring's box: its font-size is the ringed word's em as shown (ReceiptShot sizes it from the OCR box)
    const ring = [...q.querySelectorAll<HTMLElement>("[data-receipt-crop] span[aria-hidden]")].find((s) => s.getBoundingClientRect().width > 0);
    return {
      continueBottom: Math.round(cont.getBoundingClientRect().bottom + scrollY),
      firstRadioBottom: Math.round(radio.getBoundingClientRect().bottom + scrollY),
      ringEm: ring ? Math.round(parseFloat(getComputedStyle(ring).fontSize) * 10) / 10 : 0,
      ringBoxH: ring ? Math.round(ring.getBoundingClientRect().height * 10) / 10 : 0,
      notice: !!document.querySelector(".ck-note"),
      // the router keeps earlier screens in the page, hidden: count the rendered ones (an sr-only H1 still renders)
      h1s: [...document.querySelectorAll("h1")].filter((h) => h.checkVisibility()).length,
      h1Text: [...document.querySelectorAll("h1")].filter((h) => h.checkVisibility()).map((h) => h.textContent),
    };
  });
}

async function markAiExtraction(page: Page, id: string) {
  await page.evaluate(
    (caseId) =>
      new Promise<void>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const store = req.result.transaction("slots", "readwrite").objectStore("slots");
          const get = store.get([caseId, "extraction"]);
          get.onsuccess = () => {
            const rec = get.result as { value: { result: { provider: string } } };
            rec.value.result.provider = "gemini";
            const put = store.put(rec);
            put.onsuccess = () => res();
            put.onerror = () => rej(put.error);
          };
          get.onerror = () => rej(get.error);
        };
      }),
    id,
  );
}

test("Check: the first question fits the first screen and the ringed receipt value reads at 15 px or more", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: DESK.w, height: DESK.h });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  const out: Record<string, unknown> = {};
  for (const state of ["notice", "no-notice"] as const) {
    if (state === "no-notice") {
      await markAiExtraction(page, id);
      await page.reload();
    }
    await expect(page.locator("[data-mismatch]").first()).toBeVisible({ timeout: 20_000 });
    await page.setViewportSize({ width: DESK.w, height: DESK.h });
    const d = await measure(page);
    await page.setViewportSize({ width: PHONE.w, height: PHONE.h });
    const p = await measure(page);
    out[state] = { desk: d, phone: p };
    expect(d.notice, state).toBe(state === "notice");
    expect(d.h1s, `one H1: ${JSON.stringify(d.h1Text)}`).toBe(1);
    expect(d.firstRadioBottom, `${state} 1440: first answer on the first screen`).toBeLessThanOrEqual(DESK.h);
    if (state === "notice") expect(d.continueBottom, "1440 with the notice: Continue within one short scroll").toBeLessThanOrEqual(DESK.h + DESK.shortScroll);
    else expect(d.continueBottom, "1440 without the notice: Continue on the first screen").toBeLessThanOrEqual(DESK.h);
    expect(p.firstRadioBottom, `${state} 390: first answer on the first screen`).toBeLessThanOrEqual(PHONE.h);
    expect(d.ringEm, "1440 ringed value em").toBeGreaterThanOrEqual(MIN_RING_EM);
    // at 390 the whole ringed row shows (taste-7 ruling 7), its margins trimmed, and the value still reads at 15 px
    expect(p.ringEm, "390 ringed value em (the whole row)").toBeGreaterThanOrEqual(MIN_RING_EM);
  }
  test.info().annotations.push({ type: "measure", description: JSON.stringify(out) });
  console.log("CHECK-MEASURE", JSON.stringify(out));
});
