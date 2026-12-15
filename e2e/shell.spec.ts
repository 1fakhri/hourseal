// V3 Task 1: the case shell (design-direction-v3 §4 "App") on the India sample case: the step rail with the screen's own
// step current, the case file pane (a closed "Case details" disclosure below 1180 px), and on a phone the 56 px top bar,
// the step line with its four bars, and nothing the sticky chrome covers.
import { expect, test, type Page } from "@playwright/test";
import { cleanupCoreCases, demoFilesReady, extract, pickMismatchSide, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { idbPut } from "./helpers/idb";
import { coveredByBars, v3Audit } from "./helpers/v3";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const caseFileRows = ["Files", "Paid at", "Amount", "UTR", "Paid to"];

test("desktop: the rail, the current step and the case file; at 1100 the case file is a closed disclosure", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const rail = page.getByRole("navigation", { name: "Steps" });
  await expect(rail.getByRole("list", { name: "Your progress" }).locator(":scope > li")).toHaveCount(4);
  await expect(rail.getByRole("link", { name: "Evidence" })).toHaveAttribute("aria-current", "step");
  await expect(rail.getByRole("link", { name: "Your case" })).toHaveAttribute("href", /\/case\/[0-9a-f-]{36}$/);
  await expect(rail.getByRole("note", { name: "Sample case with sample files. Nothing is filed." })).toBeVisible();
  await expect(page.getByRole("banner").getByText("Sample case", { exact: true })).toBeVisible();
  // the top bar names the case once the sample files have chosen the victim, and follows a new pick, without a reload
  // (the shell and the screen share one copy of the case's data: fix round 1, finding 2)
  const caseName = page.locator(".topbar .case-name");
  await expect(caseName).toHaveText(/^Meera's case/);
  await page.getByRole("radio", { name: "Mumbai Cyber Cell" }).check();
  await expect(caseName).toHaveText(/^Mumbai's case/);
  await page.getByRole("radio", { name: "Meera Iyer" }).check();
  await expect(caseName).toHaveText(/^Meera's case/);
  const pane = page.getByRole("complementary", { name: "Case file" });
  await expect(pane).toBeVisible();
  await expect(pane.locator("dt")).toHaveText(caseFileRows);
  await expect(page.locator("details.casefile-m")).toBeHidden();
  const values = await pane.locator("dd").allTextContents();

  await page.setViewportSize({ width: 1100, height: 900 });
  await expect(pane).toBeHidden();
  const details = page.locator("details.casefile-m");
  await expect(details).toBeVisible();
  await expect(details).not.toHaveAttribute("open", "");
  const summary = details.locator("summary");
  await expect(summary).toContainText("Case details");
  await summary.click();
  await expect(details.locator("dt")).toHaveText(caseFileRows);
  await expect(details.locator("dd")).toHaveText(values);
});

test("phone: the 56 px top bar, the step line and its bars, the disclosure, the v3 checks and nothing under the bars", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  // the router keeps the /demo screen it came from, hidden: only the shown top bar counts
  expect((await page.locator(".topbar:visible").boundingBox())!.height).toBe(56);
  // V3 final fix F3: a phone says "Sample case" on every case screen, in the top bar, beside the clock and never over it
  await expectSampleTag(page, "evidence 390");
  const mstep = page.locator(".mstep");
  await expect(mstep).toBeVisible();
  await expect(mstep.locator("> span").first()).toHaveText("Evidence, step 1 of 4");
  const bars = mstep.locator(".bar i");
  await expect(bars).toHaveCount(4);
  const colours = await bars.evaluateAll((is) => is.map((i) => getComputedStyle(i).backgroundColor));
  expect(colours.filter((c) => c === "rgb(12, 85, 99)")).toHaveLength(1);
  await expect(page.locator("details.casefile-m summary")).toBeVisible();
  await expect(page.locator("nav.rail")).toBeHidden(); // the step line stands in for the rail
  await v3Audit(page, "evidence 390");
  expect(await coveredByBars(page)).toEqual([]);

  // the case home on a phone: the tag, and the call block says plainly this is a sample (the call still dials 1930)
  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectSampleTag(page, "home 390");
  const block = page.locator(".call-block:visible");
  await expect(block.locator(".sample-call")).toHaveText("This is a sample case. In a real case you would call 1930 now.");
  // right over the call: on screen whenever the call button is
  const call = block.getByRole("link", { name: "Call 1930" });
  await expect(call).toHaveAttribute("href", "tel:1930");
  await call.scrollIntoViewIfNeeded();
  await expect(block.locator(".sample-call")).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("home-390-call.png") });
  await v3Audit(page, "home 390");
  expect(await coveredByBars(page)).toEqual([]);
});

// V3 final fix F3: the phone's top bar holds the "Sample case" tag at every phone width, while the clock counts down and
// after the hour (its longest words), with nothing past the screen's edge. A case written straight into this page's
// device store (no server case, no seal).
test("phone top bar: the Sample case tag fits at 320, 360 and 390, in the hour and after it", async ({ page }) => {
  test.setTimeout(120_000);
  const id = "a0000000-0000-4000-8000-0000000000e1";
  await page.goto("/cases");
  for (const [phase, ago] of [
    ["in the hour", 10 * 60_000],
    ["after the hour", 65 * 60_000],
    ["days later", 3 * 86_400_000 + 5 * 3_600_000],
  ] as const) {
    const at = new Date(Date.now() - ago).toISOString();
    await idbPut(page, [{ store: "cases", value: { id, country: "in", role: "victim", tz: "Asia/Kolkata", openedAt: at, scamAt: at, scamAtSource: "demo", isDemo: true, status: "evidence" } }]);
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/case/${id}`);
      await expect(page.locator(".clock-mini:visible b")).not.toHaveText("--:--");
      await expectSampleTag(page, `${phase} ${width}`);
      const past = await page.evaluate(() => [...document.querySelectorAll(".topbar *")].filter((e) => (e as HTMLElement).checkVisibility() && e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className.toString()));
      expect(past, `${phase} ${width}: nothing in the bar past the screen's edge`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${phase} ${width}: no sideways scroll`).toBe(true);
    }
  }
});

/** The shown top bar's "Sample case" tag: on screen, whole, inside the bar and clear of the clock and the close button. */
async function expectSampleTag(page: Page, label: string) {
  const bar = page.locator(".topbar:visible");
  const tag = bar.locator(".sample-tag");
  await expect(tag, `${label}: the Sample case tag`).toBeVisible();
  await expect(tag).toHaveText("Sample case");
  const fit = await bar.evaluate((b) => {
    const r = (sel: string) => b.querySelector(sel)!.getBoundingClientRect();
    const tag = r(".sample-tag");
    const right = r(".topbar-right");
    const el = b.querySelector<HTMLElement>(".sample-tag")!;
    return { inBar: tag.left >= 0 && tag.right <= innerWidth, clear: tag.right <= right.left, whole: el.scrollWidth <= el.clientWidth + 1, h: Math.round(b.getBoundingClientRect().height) };
  });
  expect(fit, `${label}: the tag fits beside the clock`).toEqual({ inBar: true, clear: true, whole: true, h: 56 });
}

// One scroll offset (fix round 1, finding 1): the html scroll-padding is the only one, so a beat brought into view lands
// with its top right under the case head (the top bar, plus the step line on a phone), not twice as far down.
// V3 T5: Check is one question per page. A new page opens at its top, its H1 right under the case head and focused, at
// both widths (one sample case for both: the demo route is rate-limited). The rail lists the case's own questions.
test("Check: each question page opens at its top, its heading under the case head; the rail names the open question", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/case/${id}/review?q=mismatch`);
    await expect(page.locator('section[data-beat="mismatch"]:visible')).toHaveCount(1);
    if (w > 720) {
      const subs = page.locator(".rail-subs:visible li");
      await expect(subs).toHaveText(["What doesn't match", "The numbers", "Who you paid"]);
      await expect(subs.nth(0)).toHaveAttribute("aria-current", "step");
    }
    // the first page scrolled down, then answered: the next opens at its top
    for (let i = 0; i < 4 && (await page.locator('section[data-beat="mismatch"]:visible').count()); i++) {
      await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }));
      await pickMismatchSide(page, "receipt");
    }
    await expect(page).toHaveURL(/\?q=numbers$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    const h1 = page.locator("main h1:visible");
    await expect(h1).toHaveText("Check the numbers");
    await expect(h1).toBeFocused();
    const top = await h1.evaluate((el) => el.getBoundingClientRect().top - parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--case-head")));
    expect(top, `${w}: the heading under the case head`).toBeGreaterThanOrEqual(0);
    if (w > 720) await expect(page.locator('.rail-subs:visible li[aria-current="step"]')).toHaveText("The numbers");
    // and the html scroll-padding is the case head itself
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop)).toBe(w > 720 ? "64px" : "100px");
  }
});

// The scroll offset follows the sticky chrome a page shows (T3 fix round 1): the top bar alone on /demo (64 px, 56 on a
// phone), the top bar and the step line on /start (64, 100 on a phone), nothing on the landing, whose header scrolls away.
for (const [w, h, demo, start] of [
  [1440, 900, "64px", "64px"],
  [390, 844, "56px", "100px"],
] as const) {
  test(`at ${w} the scroll offset is the sticky chrome on screen: none on the landing, the top bar on /demo, and the step line too on /start`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: w, height: h });
    const padding = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop);
    await page.goto("/");
    expect(await padding(), "/").toBe("auto");
    await page.goto("/demo");
    await expect.poll(padding, { message: "/demo" }).toBe(demo);
    await page.goto("/start");
    await expect.poll(padding, { message: "/start" }).toBe(start);
  });
}

// WCAG 2.4.11 on /demo (T3 fix round 1): moving focus back up the page brings the focused button out from under the
// sticky top bar.
test("/demo at 390: Shift+Tab back to India's button lands it below the sticky top bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  const start = page.getByRole("button", { name: /Start this case/ });
  await expect(start).toHaveCount(2);
  await expect(start.first()).toBeEnabled();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop)).toBe("56px");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await start.nth(1).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(start.nth(0)).toBeFocused();
  const barBottom = await page.locator(".topbar:visible").evaluate((el) => el.getBoundingClientRect().bottom);
  await expect.poll(() => start.nth(0).evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(barBottom);
});

// The case head's scroll offset follows the case shell on screen (fix round 2, finding 3): after a client-side
// navigation away, the router keeps the case screen in the DOM, hidden (cacheComponents), and the offset must not stay.
test("leaving a case for the landing by client navigation drops the case head's scroll offset", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const padding = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop);
  expect(await padding()).toBe("100px");
  await page.getByRole("link", { name: "HourSeal home" }).first().click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  // the case screen is still in the document, hidden (else this would not test the leak)
  expect(await page.locator(".topbar").count()).toBeGreaterThan(0);
  await expect(page.locator(".topbar:visible")).toHaveCount(0);
  await expect.poll(padding).toBe("auto");
  expect(await page.evaluate(() => ["has-topbar", "has-mstep"].filter((c) => document.documentElement.classList.contains(c)))).toEqual([]);
});
