// V3 Task 7: Seal, from build/mockups-v3/sealing.html, sealed.html and color/c/sealed-1440.png. ONE local seal (the
// India sample case, against the local server only): the /api/seal request is held 2.5 s before it goes on, so the
// sealing state is on screen long enough to read, then the sealed page at 1440, 390 and 768 (and 1024), and once more
// under reduced motion. A seal that holds is petrol (#0c5563), never green; while sealing the seal is ink.
import { expect, test, type Page } from "@playwright/test";
import { actionBar, cleanupCoreCases, confirmAll, demoFilesReady, extract, startDemo } from "./helpers/coreLoop";
import { hasSupabaseEnv, localCase, ownSession } from "./helpers/cases";
import { coveredByBars, v3Audit } from "./helpers/v3";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const PETROL = "rgb(12, 85, 99)";
const INK = "rgb(11, 12, 15)";

/** The case seal on screen in `scope` (its viewBox is the mockup's), by the first one found. */
const sealIn = (page: Page, scope: string) => page.locator(`${scope} svg[viewBox="-52 -52 104 104"]:visible`).first();
/** How many of the seal's 64 marks are pressed (drawn at full opacity). */
const pressed = (page: Page) => sealIn(page, "main").locator('line[opacity="1"]').count();
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("India: sealing presses the seal mark by mark; sealed shows the call, the stamped documents and Your seal", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize(DESKTOP);
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  await confirmAll(page, id);

  // hold the seal request 2.5 s before it goes on (the seal itself is the local server's, once)
  await page.route("**/api/seal", async (route) => {
    await new Promise((r) => setTimeout(r, 2_500));
    await route.continue().catch(() => {});
  });
  await actionBar(page).getByRole("button", { name: "Seal my evidence pack" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));

  // ---- sealing (sealing.html)
  // fast: the sealing page is on screen at once (and a failure here ends the test before the held seal goes on)
  await expect(page.getByRole("heading", { level: 1, name: "Sealing your evidence" })).toBeVisible({ timeout: 2_000 });
  const steps = page.getByRole("list", { name: "Sealing progress" }).locator("li");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(1)).toHaveClass(/(^|\s)now(\s|$)/, { timeout: 10_000 });
  await expect(steps.nth(0)).toHaveClass(/(^|\s)done(\s|$)/);
  await expect(steps.nth(0)).toContainText("Hashing your files");
  await expect(steps.nth(1)).toContainText("Contacting the timestamp authority");
  await expect(steps.nth(2)).toHaveClass(/(^|\s)todo(\s|$)/);
  await expect(steps.nth(2)).toContainText("Sealed");
  await expect(page.getByText("Your seal is pressed from the fingerprint as it is made.")).toBeVisible();
  const seal = sealIn(page, "main");
  await expect(seal).toHaveAttribute("width", "260");
  // while it is being made the seal is ink, and it presses mark by mark in hash order
  await expect(seal.locator(".seal-edge")).toHaveCSS("fill", INK);
  const first = await pressed(page);
  await page.waitForTimeout(500);
  const second = await pressed(page);
  expect(second, `marks pressed: ${first}, then ${second} 500 ms later`).toBeGreaterThan(first);
  expect(second).toBeLessThan(64);

  // ---- sealed (sealed.html)
  await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 60_000 });
  await page.unroute("**/api/seal");
  await expect(page.getByTestId("pack-local-time")).toHaveText(/^Sealed \d{1,2}:\d{2} (AM|PM) IST, \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Call 1930" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await expect(main.getByRole("button", { name: "I've called 1930" })).toHaveClass(/(^|\s)btn-quiet(\s|$)/);
  // a sample case's call says plainly it is a sample (V3 final fix F3); the call still dials 1930
  await expect(main.locator(".sample-call")).toHaveText("This is a sample case. In a real case you would call 1930 now.");
  await expect(main.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  await expect(main.getByRole("button", { name: "Download the PDF" })).toHaveClass(/(^|\s)btn-ink(\s|$)/);
  const tabs = main.getByRole("tablist", { name: "Your documents" });
  await expect(tabs.getByRole("tab")).toHaveText(["Bank letter", "Call script", "Police form"]);
  await expect(tabs.getByRole("tab", { name: "Bank letter" })).toHaveAttribute("aria-selected", "true");
  // the letter's stamp: the case seal at 104 px, turned -8°, pressed in petrol
  const stamp = main.getByRole("tabpanel").locator(".paper-foot svg.stamp");
  await expect(stamp).toBeVisible();
  expect((await stamp.boundingBox())!.width).toBeGreaterThan(104); // turned, its box is wider than the 104 px seal
  await expect(stamp).toHaveAttribute("width", "104");
  await expect(stamp).toHaveCSS("transform", /^matrix\(0\.990268, -0\.139173, 0\.139173, 0\.990268, 0, 0\)$/);
  await expect(stamp.locator(".seal-edge")).toHaveCSS("fill", PETROL);
  await expect(main.getByRole("heading", { level: 2, name: "What to do next" })).toBeVisible();
  await expect(main.locator("ul.steplist > li").first()).toBeVisible();

  // Your seal, in the case file's pane at 1440: the seal in petrol, the fingerprint, the timestamp, the verify link
  const aside = page.getByRole("complementary", { name: "Your seal" });
  await expect(aside).toBeVisible();
  await expect(aside.getByRole("heading", { level: 2 })).toHaveText(/^Your seal\s*Version 1$/);
  await expect(sealIn(page, ".app-aside")).toHaveAttribute("width", "200");
  await expect(sealIn(page, ".app-aside").locator(".seal-edge")).toHaveCSS("fill", PETROL);
  await expect(aside.getByText("Each mark is one character of the fingerprint below.")).toBeVisible();
  await expect(aside.locator(".hash")).toHaveText(/^[0-9a-f]{64}$/);
  await expect(aside.locator(".hash")).toHaveCSS("font-family", /Plex Mono/);
  await expect(aside.getByText(/^Signed by \S+ at \d{1,2}:\d{2} (AM|PM) IST$/)).toBeVisible();
  await expect(aside.getByTestId("pack-verify-link")).toHaveText(/\/verify\/[A-Za-z0-9_-]+$/);
  await expect(aside.getByRole("button", { name: "Copy the link" })).toBeVisible();
  await expect(aside.getByRole("link", { name: /^Send on WhatsApp/ })).toBeVisible();
  expect(await coveredByBars(page), "1440: nothing under the bars").toEqual([]);
  await v3Audit(page, "sealed 1440");

  // ---- 390: Your seal is in the page's flow under the call row, whole when scrolled to, never only in Case details
  await page.setViewportSize(PHONE);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const inline = main.getByTestId("seal-aside");
  await expect(inline).toBeVisible();
  await expect(page.locator("details.casefile-m [data-testid='seal-aside']")).toHaveCount(0);
  // under the call row: after it in the page and below it on screen
  const under = await inline.evaluate((el) => {
    const row = document.querySelector("main .call-row");
    if (!row) return false;
    const follows = !!(row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return follows && el.getBoundingClientRect().top >= row.getBoundingClientRect().bottom;
  });
  expect(under, "Your seal sits under the call row").toBe(true);
  await inline.scrollIntoViewIfNeeded();
  const box = (await inline.boundingBox())!;
  const head = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--case-head")));
  expect(box.height, "Your seal fits on the phone's screen").toBeLessThanOrEqual(PHONE.height - head);
  await inline.evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
  const shown = (await inline.boundingBox())!;
  expect(shown.y, "Your seal is whole on screen, under the sticky head").toBeGreaterThanOrEqual(head - 1);
  expect(shown.y + shown.height).toBeLessThanOrEqual(PHONE.height + 1);
  await expect(inline.getByTestId("pack-verify-link")).toBeVisible();
  await expect(inline.getByRole("button", { name: "Copy the link" })).toBeVisible();
  await expect(sealIn(page, "main [data-testid='seal-aside']").locator(".seal-edge")).toHaveCSS("fill", PETROL);
  expect(await noSideScroll(page), "390: no sideways scroll").toBe(true);
  expect(await coveredByBars(page), "390: nothing under the bars").toEqual([]);
  await v3Audit(page, "sealed 390");

  // ---- tablet: no sideways scroll, the seals keep their size inside their column
  for (const width of [768, 1024]) {
    await page.setViewportSize({ width, height: 1024 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    expect(await noSideScroll(page), `${width}: no sideways scroll`).toBe(true);
    const s = (await sealIn(page, "main [data-testid='seal-aside']").boundingBox())!;
    const col = (await main.boundingBox())!;
    expect(s.width, `${width}: Your seal at 200 px`).toBeCloseTo(200, 0);
    expect(s.x + s.width, `${width}: the seal inside the content column`).toBeLessThanOrEqual(col.x + col.width + 1);
    const st = (await stamp.boundingBox())!;
    expect(st.x + st.width, `${width}: the stamp inside the content column`).toBeLessThanOrEqual(col.x + col.width + 1);
  }

  // ---- reduced motion: the end state at once, nothing animates
  await page.setViewportSize(DESKTOP);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 20_000 });
  await expect(sealIn(page, ".app-aside").locator(".seal-edge")).toHaveCSS("fill", PETROL);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getAnimations().length), "no animation under reduced motion").toBe(0);
});

// V3 final fix F1: the case is sealed the moment the seal record is back, not when the press has finished. NO seal: the
// /api/seal answer is the test's own (a made-up record, never sent on to the server), so nothing is timestamped. The
// user leaves the sealing page mid-press by the rail's "Your case": the case home, the phone's step line and the Seal
// screen all say sealed.
test("leaving the sealing page mid-press: the case is sealed everywhere (no seal: the answer is mocked)", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize(DESKTOP);
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  await confirmAll(page, id);
  let sealPosts = 0;
  await page.route("**/api/seal", async (route) => {
    sealPosts++;
    // the timestamp authority's answer, made up here: the request never reaches the server
    await new Promise((r) => setTimeout(r, 300));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ slug: "e2e-mocked-seal", tsa: "Test TSA", tsaTime: new Date().toISOString(), tsr: "", version: 1, packId: "00000000-0000-4000-8000-0000000000f1" }),
    });
  });
  await actionBar(page).getByRole("button", { name: "Seal my evidence pack" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  const sealing = page.getByRole("heading", { level: 1, name: "Sealing your evidence" });
  await expect(sealing).toBeVisible();
  // the record is back (the Sealed step is current) while the seal is still pressing
  const steps = page.getByRole("list", { name: "Sealing progress" }).locator("li");
  await expect(steps.nth(2)).toHaveClass(/(^|\s)(now|done)(\s|$)/, { timeout: 20_000 });
  expect(await sealing.isVisible(), "still on the sealing page: the press is not whole yet").toBe(true);
  expect(await pressed(page), "still pressing").toBeLessThan(64);
  await page.getByRole("navigation", { name: "Steps" }).getByRole("link", { name: "Your case" }).click();
  await page.waitForURL(new RegExp(`/case/${id}$`));

  // stored as sealed, and every screen reads it so
  await expect.poll(async () => (await localCase(page, id))?.status, { timeout: 10_000 }).toBe("sealed");
  await page.setViewportSize(PHONE);
  await expect(page.locator(".mstep:visible > span").first()).toHaveText("All 4 steps done");
  await page.setViewportSize(DESKTOP);
  await page.getByRole("navigation", { name: "Steps" }).getByRole("link", { name: "Seal" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/pack$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your evidence is sealed. If you haven't yet, call 1930 now." })).toBeVisible({ timeout: 20_000 });
  // a fresh load says so too (the device store, not the screen's memory)
  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(page.locator(".mstep:visible > span").first()).toHaveText("All 4 steps done");
  await page.goto("/cases");
  await expect(page.getByText("Sealed", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(sealPosts, "one seal request, answered by the test").toBe(1);
  await page.unroute("**/api/seal");
});
