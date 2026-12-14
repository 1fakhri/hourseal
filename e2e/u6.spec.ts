// U6 (defects from the post-U5 production capture): what the phone draws, measured on the rules path (run against a
// local production build on an invalid Gemini key). Items 2 (each Check beat's primary answer on the screen), 3 (the
// report's urgent action on the first screen, the sticky bar not competing with it), 4 (who-paid labels fit at 360 and
// 390), 5 (no one-letter line in a UPI ID or the verify link), 7 (the amount choices are separate buttons), 10 (the
// receipt crop holds its ring) and 11 (icons centred with their centred text).
// `npx playwright test e2e/u6.spec.ts --project=chromium`; with SHOTS=1 it also writes the u6-* frames to
// pitch/screenshots/dev (never another prefix). U6_ONLY=in|id runs one walk.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { answerCheck, cleanupCoreCases, demoFilesReady, extract, pickMismatchSide, readStory, seal, slot, startDemo } from "./helpers/coreLoop";
import { inViewport, linesOf, offCentre, orphans, overflowingButtons, scrollTop, viewBox, viewBoxes } from "./helpers/layout";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
// independent walks: one failing never skips the other (run with --workers=1 to keep memory low)
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const SHOTS = !!process.env.SHOTS;
const only = process.env.U6_ONLY;
const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const VIEW = resolve(OUT, "u6-measures.json");
const measures: Record<string, unknown> = SHOTS && existsSync(VIEW) ? JSON.parse(readFileSync(VIEW, "utf8")) : {};
const note = (k: string, v: unknown) => {
  measures[k] = v;
  if (SHOTS) writeFileSync(VIEW, JSON.stringify(measures, null, 2));
};
test.beforeAll(() => {
  if (SHOTS) mkdirSync(OUT, { recursive: true });
});

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const HIDE_DEV = "nextjs-portal{display:none!important}";

/** A frame, only with SHOTS=1: the viewport as it is (or the full page). */
async function shot(page: Page, name: string, full = false) {
  if (!SHOTS) return;
  await page.addStyleTag({ content: HIDE_DEV });
  await page.waitForTimeout(400);
  const w = page.viewportSize()!.width;
  await page.screenshot({ path: `${OUT}/u6-${name}-${w}${full ? "-full" : ""}.png`, fullPage: full });
}
/** `loc`'s top just under the sticky header. */
async function under(page: Page, loc: Locator) {
  await loc.first().evaluate((el) => {
    const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - header - 16, behavior: "instant" });
  });
  await page.waitForTimeout(300);
}

/** Item 2: the open beat's primary answer, as drawn, inside the phone's screen and 48 px high. */
async function primaryOnScreen(page: Page, tag: string, name: RegExp) {
  const b = await viewBox(page.locator('section[data-state="open"]').getByRole("button", { name }));
  note(`item2-${tag}`, b);
  expect.soft(inViewport(b), `${tag}: "${b.text}" at ${b.top}-${b.bottom} of ${b.vh}`).toBe(true);
  expect.soft(b.height, `${tag}: 48 px target`).toBeGreaterThanOrEqual(48);
}

/** Item 2: at the end of the page the sticky answer is in its own place and covers no row of the beat. */
async function coversNothing(page: Page, tag: string, rows: string) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(300);
  const hits = await page.evaluate(
    ({ rows }) => {
      const bar = [...document.querySelectorAll('section[data-state="open"] [data-beat-primary]')].find((e) => (e as HTMLElement).checkVisibility());
      if (!bar) return ["no sticky answer"];
      const b = bar.getBoundingClientRect();
      return [...document.querySelectorAll(rows)]
        .filter((e) => (e as HTMLElement).checkVisibility())
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.bottom > b.top + 0.5 && r.top < b.bottom - 0.5 && r.right > b.left && r.left < b.right)
        .map(({ e }) => (e.textContent ?? "").slice(0, 60));
    },
    { rows },
  );
  note(`item2-${tag}-covers`, hits);
  expect.soft(hits, `${tag}: the sticky answer covers`).toEqual([]);
}

/** The visible filled (primary) actions in the page, by their words. */
const filledActions = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main a, main button")]
      .filter((el) => el.classList.contains("btn-primary") && el.checkVisibility())
      .map((el) => (el.textContent ?? "").trim()),
  );

/** Item 3: on the report's first phone screen the urgent action shows, and the sticky bar is not Seal. */
async function urgentFirst(page: Page, tag: string, name: RegExp) {
  await page.setViewportSize(PHONE);
  await scrollTop(page);
  const all = await viewBoxes(page.getByRole("link", { name }));
  const bar = await viewBox(page.locator("[data-sticky-bar]"));
  note(`item3-${tag}`, { action: all, bar: bar.text });
  expect.soft(all.some(inViewport), `${tag}: ${JSON.stringify(all.map((b) => [b.text, b.top, b.bottom]))} on a ${all[0]?.vh} px screen`).toBe(true);
  expect.soft(bar.text, `${tag}: the sticky bar`).not.toContain("Seal my evidence pack");
}

test("U6: India demo (items 2, 3, 4, 5, 6, 10, 11)", async ({ page }) => {
  test.skip(!!only && only !== "in");
  test.setTimeout(600_000);
  // item 11: the landing's trust lines, icon and words centred as one
  await page.setViewportSize(PHONE);
  await page.goto("/");
  // R1's landing has no icon trust list any more (one privacy line under the CTA): item 11 has nothing left to measure
  const trust = page.getByRole("list", { name: "What we promise" }).getByRole("listitem");
  if (await trust.count()) {
    const trustOff = await Promise.all([0, 1, 2].map((i) => offCentre(trust.nth(i))));
    note("item11-landing-390", trustOff);
    await trust.first().scrollIntoViewIfNeeded();
    for (const [i, off] of trustOff.entries()) expect.soft(off, `trust line ${i + 1}: off centre by ${off} px`).toBeLessThanOrEqual(4);
  }
  await shot(page, "in-00-landing");

  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  // item 5: what the AI sees, the receipt's values on the phone
  await page.setViewportSize(PHONE);
  const aiValues = page.locator("dl dd").filter({ visible: true });
  await expect(aiValues.first()).toBeVisible({ timeout: 20_000 });
  await aiValues.first().scrollIntoViewIfNeeded();
  const aiOrphans = await orphans(aiValues);
  note("item5-ai-sees-390", aiOrphans);
  await shot(page, "in-02-evidence-files", true);
  expect.soft(aiOrphans, "What the AI sees: a one-letter line").toEqual([]);

  await extract(page, id);
  await page.setViewportSize(PHONE);
  await scrollTop(page);
  // item 10: the phone's receipt crop holds its whole ring (the outline too)
  // R2: the phone's row crop is its own element (R4: its "See the whole receipt" sits in the caption above it)
  const crop = page.locator("[data-mismatch] .ev-sm [data-receipt-crop]").first();
  await crop.scrollIntoViewIfNeeded();
  // the amount's box as the receipt reader found it (tight on the printed value)
  const receipts = (await slot(page, id, "receipts")) as Array<{ fields: { amount?: { bbox?: { x0: number; y0: number; x1: number; y1: number } } } }>;
  const bbox = receipts[0].fields.amount!.bbox!;
  const ring = await crop.evaluate((c, bbox) => {
    const box = c.getBoundingClientRect();
    const r = c.querySelector('span[aria-hidden="true"]')!;
    const rb = r.getBoundingClientRect();
    const o = parseFloat(getComputedStyle(r).outlineWidth) || 0;
    // where the ring falls on the receipt as drawn: the image's own rendered scale and offset
    const img = c.querySelector("img")!;
    const ib = img.getBoundingClientRect();
    const s = ib.width / img.naturalWidth;
    const onImage = { x0: (rb.left - ib.left) / s, y0: (rb.top - ib.top) / s, x1: (rb.right - ib.left) / s, y1: (rb.bottom - ib.top) / s };
    return {
      crop: { top: box.top, bottom: box.bottom, left: box.left, right: box.right },
      ring: { top: rb.top - o, bottom: rb.bottom + o, left: rb.left - o, right: rb.right + o },
      onImage,
      // within one image pixel: the ring's box is placed in percent, so its edges land a sub-pixel off the reader's box
      holdsValue: onImage.x0 <= bbox.x0 + 1 && onImage.y0 <= bbox.y0 + 1 && onImage.x1 >= bbox.x1 - 1 && onImage.y1 >= bbox.y1 - 1,
      bbox,
    };
  }, bbox);
  note("item10-crop-390", ring);
  await shot(page, "in-08-check-mismatch");
  for (const side of ["top", "left"] as const) expect.soft(ring.ring[side], `ring ${side} inside the crop`).toBeGreaterThanOrEqual(ring.crop[side]);
  for (const side of ["bottom", "right"] as const) expect.soft(ring.ring[side], `ring ${side} inside the crop`).toBeLessThanOrEqual(ring.crop[side]);
  // and the ring is around the value on the receipt, not shifted off it (the frame's ring cut through the digits)
  expect.soft(ring.holdsValue, `the ring ${JSON.stringify(ring.onImage)} holds the value ${JSON.stringify(ring.bbox)}`).toBe(true);

  // item 2: the numbers beat
  await pickMismatchSide(page, "receipt");
  await expect(page.locator('section[data-beat="numbers"]')).toHaveAttribute("data-state", "open");
  await page.waitForTimeout(1000); // the app brings the beat into view
  await primaryOnScreen(page, "in-numbers-390", /^Yes, these match my receipt$/);
  await shot(page, "in-09-check-numbers");
  // item 5: the UPI ID in the numbers
  const numberValues = page.locator('section[data-beat="numbers"] [data-field] button span.font-mono, section[data-beat="numbers"] [data-field] button span.mono');
  const numOrphans = await orphans(numberValues);
  note("item5-numbers-390", numOrphans);
  expect.soft(numOrphans, "numbers: a one-letter line").toEqual([]);
  await coversNothing(page, "in-numbers-390", 'section[data-beat="numbers"] [data-field]');
  await shot(page, "in-09-check-numbers-end");
  await page.locator('section[data-beat="numbers"]').getByRole("button", { name: /^Yes, these match my receipt$/ }).filter({ visible: true }).click();
  await expect(page.locator('section[data-beat="suspects"]')).toHaveAttribute("data-state", "open");
  await page.waitForTimeout(1000);
  // fix round 1, I2: while only the "Check these first" cards are on screen the group answer is not; it is once the
  // "Found in your chat" list is
  // scrolled so the list's heading ("Found in your chat") is just below the screen: only the check cards are on it
  await page.getByText("Found in your chat", { exact: true }).evaluate((h) =>
    window.scrollTo({ top: h.getBoundingClientRect().top + window.scrollY - window.innerHeight - 4, behavior: "instant" }),
  );
  await page.waitForTimeout(300);
  const whileChecks = await page.evaluate(() => {
    const vh = window.innerHeight;
    const bar = [...document.querySelectorAll('section[data-beat="suspects"] [data-beat-primary]')].find((e) => (e as HTMLElement).checkVisibility());
    const firstRest = [...document.querySelectorAll("h3")].find((h) => h.textContent === "Found in your chat");
    return { vh, barTop: bar ? Math.round(bar.getBoundingClientRect().top) : null, restTop: firstRest ? Math.round(firstRest.getBoundingClientRect().top) : null };
  });
  note("item2-in-suspects-checks-390", whileChecks);
  await shot(page, "in-10-check-who-paid");
  expect.soft(whileChecks.restTop, "the list starts below the screen here").toBeGreaterThanOrEqual(whileChecks.vh);
  expect.soft(whileChecks.barTop, "no group answer over the check cards").toBeGreaterThanOrEqual(whileChecks.vh);
  await page.getByText("Found in your chat", { exact: true }).evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - window.innerHeight / 2, behavior: "instant" }));
  await page.waitForTimeout(300);
  await primaryOnScreen(page, "in-suspects-390", /^Yes, these are the scammer's$/);
  await shot(page, "in-10-check-who-paid-list");
  // item 4: every who-paid label fits its button and its group, at 360 and 390
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(300);
    const over = await overflowingButtons(page.locator('section[data-beat="suspects"]'));
    note(`item4-who-paid-${width}`, over);
    if (width === 360) await shot(page, "in-10-check-who-paid", true);
    expect.soft(over, `who-paid at ${width}`).toEqual([]);
  }
  await page.setViewportSize(PHONE);
  await coversNothing(page, "in-suspects-390", 'section[data-beat="suspects"] [data-suspect]');

  await answerCheck(page);
  await page.getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();
  // item 3
  await urgentFirst(page, "in-report-390", /^Call 1930/);
  await shot(page, "in-12b-report-top");
  // item 6 as drawn: the shortened quote ends at a word, with its "…"
  const story = page.getByRole("region", { name: "Read this before it goes in your report" });
  await expect.soft(story).toContainText("including family. Any…”");
  await under(page, story);
  await shot(page, "in-12c-story-card");
  await page.setViewportSize(DESKTOP);
  await under(page, story);
  await shot(page, "in-12c-story-card");
  await page.setViewportSize(PHONE);
  await page.getByRole("button", { name: "I've called 1930" }).click();
  await scrollTop(page);
  await expect.soft(page.locator("[data-sticky-bar]").filter({ visible: true })).toContainText("Seal my evidence pack");
  await shot(page, "in-12d-report-called");
  await readStory(page, "in");
  const sealed = await seal(page, id);
  // item 5: the verify link breaks at its / and . (no "ver / ify"), with no one-letter line
  await page.setViewportSize(PHONE);
  const link = page.getByTestId("pack-verify-link");
  await link.scrollIntoViewIfNeeded();
  const linkOrphans = await orphans(link);
  const linkLines = await linesOf(link);
  note("item5-verify-link-390", { lines: linkLines, orphans: linkOrphans });
  await under(page, link);
  await shot(page, "in-18-pack-verify-link");
  expect.soft(linkOrphans).toEqual([]);
  for (const l of linkLines.slice(0, -1)) expect.soft(l, "a line ends at a natural break").toMatch(/[/.\-_]$/);

  // item 11: the verify page's drop zone lock line
  await page.goto(`/verify/${sealed.public_slug}`);
  const lock = page.locator("p").filter({ hasText: "Your files stay on this device; we only compare fingerprints." }).first();
  await expect(lock).toBeVisible({ timeout: 20_000 });
  const lockOff = await offCentre(lock);
  note("item11-verify-start-390", lockOff);
  await shot(page, "in-19-verify-start");
  expect.soft(lockOff, `the lock line is off centre by ${lockOff} px`).toBeLessThanOrEqual(4);
});

test("U6: Indonesia demo (items 2, 3, 7)", async ({ page }) => {
  test.skip(!!only && only !== "id");
  test.setTimeout(600_000);
  await page.context().clearCookies();
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  await extract(page, id);
  await page.setViewportSize(PHONE);
  await scrollTop(page);
  // item 2: the numbers beat opens first; its answer on the first screen
  await expect(page.locator('section[data-beat="numbers"]')).toHaveAttribute("data-state", "open");
  await primaryOnScreen(page, "id-numbers-390", /^Yes, these are right$/);
  await shot(page, "id-08-check-numbers");
  await shot(page, "id-08-check-numbers", true);
  // item 7: the amount choices, separate buttons, no fake "suspicious transaction"
  const ask = page.locator('section[data-beat="numbers"]').getByRole("group", { name: "How much did you send here?" });
  await ask.scrollIntoViewIfNeeded();
  await expect.soft(ask).not.toContainText("12.500.000");
  const opts = await ask.evaluate((g) =>
    [...g.querySelectorAll("button")].map((b) => {
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      return { text: (b.textContent ?? "").trim(), top: r.top, bottom: r.bottom, height: r.height, border: parseFloat(cs.borderTopWidth), borderColor: cs.borderTopColor, bg: cs.backgroundColor };
    }),
  );
  note("item7-options-390", opts);
  await page.evaluate(() => window.scrollBy(0, -200));
  await shot(page, "id-09b-check-amount-question");
  expect.soft(opts.length).toBeGreaterThanOrEqual(2);
  // R2: the options are the radio rows of every other question (taste-6 ruling 6: flush rows, no boxes), each 48 px+
  for (const o of opts) expect.soft(o.height, `${o.text}: 48 px`).toBeGreaterThanOrEqual(48);
  const first = ask.getByRole("button").first();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400); // past the 150 ms colour transition
  // the chosen row's dot fills with ink (never colour alone: the dot is a shape). v3 draws it as an inset ring on the dot
  // itself (base.css: 7 px ink against the unchosen 1.5 px ink-3), so the chosen and an unchosen dot must differ there
  const ring = (b: HTMLElement) => getComputedStyle(b.querySelector(".choice-dot")!).boxShadow;
  const picked = await first.evaluate(ring);
  const other = await ask.getByRole("button").nth(1).evaluate(ring);
  note("item7-picked-dot", { picked, other });
  expect.soft(picked, "the chosen option looks chosen").toMatch(/inset/);
  expect.soft(picked, "the chosen option looks chosen").toMatch(/\b7px\b/);
  expect.soft(picked, "the chosen and an unchosen option look different").not.toBe(other);
  await page.mouse.move(0, 0);
  await shot(page, "id-09c-check-amount-answered");
  await page.setViewportSize(DESKTOP);
  await ask.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  await shot(page, "id-09c-check-amount-answered");
  await page.setViewportSize(PHONE);

  await answerCheck(page);
  await page.getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();
  // item 3
  await urgentFirst(page, "id-report-390", /^Open the IASC website/);
  await shot(page, "id-12b-report-top");
  // fix round 1, Minor 1: one filled action on the phone: the bar's; the IASC card's twin is secondary
  const filledBefore = await filledActions(page);
  note("minor1-id-report-390", filledBefore);
  expect.soft(filledBefore, "filled actions on the phone report").toEqual([expect.stringMatching(/^Open the IASC website/)]);
  await readStory(page, "id");
  await seal(page, id);
  // sealed before any IASC form is marked filed: still one filled action on the phone (not the sealed pack's link too)
  await page.setViewportSize(PHONE);
  await page.goto(`/case/${id}/report`);
  await expect(page.getByRole("heading", { level: 1, name: "Your report" })).toBeVisible();
  await page.waitForTimeout(500);
  const filledSealed = await filledActions(page);
  note("minor1-id-report-sealed-390", filledSealed);
  await shot(page, "id-12e-report-sealed-unfiled");
  expect.soft(filledSealed, "filled actions on the sealed, unfiled phone report").toEqual([expect.stringMatching(/^Open the IASC website/)]);
  await page.goto(`/case/${id}/pack`);
  await expect(page.getByTestId("pack-verify-link")).toBeVisible({ timeout: 20_000 });
  await page.setViewportSize(PHONE);
  const link = page.getByTestId("pack-verify-link");
  const linkOrphans = await orphans(link);
  note("item5-verify-link-id-390", linkOrphans);
  await under(page, link);
  await shot(page, "id-18-pack-verify-link");
  expect.soft(linkOrphans).toEqual([]);
});
