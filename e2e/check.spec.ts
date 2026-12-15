// The Check step as one question per page (V3 Task 5, build/mockups-v3 check-mismatch/numbers/who), on the production
// build with the rules filling the case (the local server has no working AI key). One India sample case and one
// Indonesia sample case: the demo route is rate-limited, so every assertion shares them.
// ?q=mismatch: the receipt and the chat side by side, both amounts ringed by the pen and the line between them, its
// note in red, and the three answers above the action bar at 1440x900 without scrolling; on a phone the question and
// both rings on the first screen. Then the numbers (a table, Edit on each row), Back with the answer kept, and who you
// paid (two compact choices per detail). Tablets 768 and 1024: no sideways scroll, the pair and the answers legible.
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, localCase, ownSession } from "./helpers/cases";
import { idbGet, idbPut } from "./helpers/idb";
import { actionBar, answerCheck, checkPage, cleanupCoreCases, demoFilesReady, extract, pickMismatchSide, slot, startDemo } from "./helpers/coreLoop";
import { coveredByBars, v3Audit } from "./helpers/v3";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const RED = "rgb(209, 41, 26)";

/** The page settled: fonts in, the pen's drawing done, at the top. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.waitForTimeout(250);
}

async function audit(page: Page, label: string) {
  await settle(page);
  await v3Audit(page, label);
  expect(await coveredByBars(page), `${label}: under the bars`).toEqual([]);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}

const mismatch = (page: Page) => page.locator('section[data-beat="mismatch"]:visible');

/** Every box on the mismatch page that matters, at the top of the page. */
async function mismatchBoxes(page: Page) {
  await settle(page);
  return page.evaluate(() => {
    const sec = [...document.querySelectorAll<HTMLElement>('section[data-beat="mismatch"]')].find((s) => s.checkVisibility())!;
    const bar = [...document.querySelectorAll<HTMLElement>(".actionbar")].find((b) => b.checkVisibility())!;
    const r = (el: Element | null) => (el ? el.getBoundingClientRect() : null);
    const vis = (sel: string) => [...sec.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height > 0).length;
    return {
      vh: innerHeight,
      vw: innerWidth,
      scrollW: document.documentElement.scrollWidth,
      barTop: r(bar)!.top,
      answers: [...sec.querySelectorAll(".choice")].map((c) => Math.round(r(c)!.bottom)),
      rings: [...sec.querySelectorAll(".pair .ringed")].map((x) => ({
        id: x.id,
        bottom: Math.round(r(x)!.bottom),
        svg: !!x.querySelector("svg.pen-ring"),
        text: (x.textContent ?? "").trim(),
        // the ring holds its words and stays inside its side of the pair (the receipt's "₹49,999.00" is the widest)
        fits: (() => {
          const ring = x.querySelector("svg.pen-ring")!.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(x.firstChild ?? x);
          const words = range.getBoundingClientRect();
          const side = x.closest("[data-side]")!.getBoundingClientRect();
          return ring.left <= words.left && ring.right >= words.right && ring.left >= side.left - 1 && ring.right <= side.right + 1;
        })(),
        visible: [...x.querySelectorAll("svg.pen-ring path")].every((p) => getComputedStyle(p).visibility !== "hidden"),
      })),
      connectors: sec.querySelectorAll(".pair svg.connector").length,
      connectorD: sec.querySelector(".pair svg.connector path")?.getAttribute("d") ?? "",
      question: Math.round(r(sec.querySelector("fieldset h2"))!.bottom),
      note: sec.querySelector(".pen-note.pair-note")?.textContent ?? null,
      noteColor: sec.querySelector(".pen-note.pair-note") ? getComputedStyle(sec.querySelector(".pen-note.pair-note")!).color : null,
      pair: [...sec.querySelectorAll(".pair > div")].map((d) => Math.round(r(d)!.width)),
      // what a phone hides: the scammer's bubble and the receipt's From, Bank and Date rows
      hidden: {
        them: vis(".pair .bub.them"),
        from: vis(".pair .r-from"),
        bank: vis(".pair .r-bank"),
        date: vis(".pair .r-date"),
      },
    };
  });
}

test("Check, India: the mismatch page, the numbers, Back, who you paid (1440, 390, 768, 1024)", async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  const url = (q: string) => `/case/${id}/review?q=${q}`;

  // ---- 1440x900: the whole question above the action bar, no scrolling
  await page.goto(url("mismatch"));
  await expect(mismatch(page)).toHaveCount(1);
  await expect(actionBar(page)).toContainText(/Question 1 of 3/);
  const d = await mismatchBoxes(page);
  test.info().annotations.push({
    type: "mismatch-1440",
    description: JSON.stringify(d),
  });
  expect(d.answers, "three answers").toHaveLength(3);
  for (const [i, b] of d.answers.entries()) expect(b, `1440: answer ${i + 1} above the action bar (${d.barTop})`).toBeLessThanOrEqual(d.barTop);
  expect(d.rings.map((x) => [x.id, x.svg])).toEqual([
    ["rA", true],
    ["rB", true],
  ]);
  expect(d.connectors, "one pen line between the two values").toBe(1);
  // fix round 1: the receipt prints its amount as the receipt does, and both rings hold their words
  expect(d.rings.map((x) => x.text)).toEqual(["₹49,999.00", expect.stringMatching(/50,000/)]);
  for (const x of d.rings) expect([x.id, x.fits, x.visible], "1440: ring fits and shows").toEqual([x.id, true, true]);
  expect(d.connectorD).toMatch(/^M[\d.]+ [\d.]+ C /);
  expect(d.note).toBe("One rupee apart. Which did you pay?");
  expect(d.noteColor).toBe(RED);
  await expect(mismatch(page).locator(".pair-cap")).toHaveText(["Your receipt", "Your chat"]);
  await audit(page, "check-mismatch 1440");

  // ---- 390x844: the question and both rings on the first screen, the first answer above the bar
  await page.setViewportSize({ width: 390, height: 844 });
  const p = await mismatchBoxes(page);
  test.info().annotations.push({ type: "mismatch-390", description: JSON.stringify(p) });
  expect(p.hidden, "390: the scammer's bubble and the receipt's From, Bank and Date rows hidden").toEqual({ them: 0, from: 0, bank: 0, date: 0 });
  for (const x of p.rings) expect(x.bottom, `390: ring ${x.id} on the first screen`).toBeLessThanOrEqual(p.vh);
  for (const x of p.rings) expect([x.id, x.fits, x.visible], "390: ring fits and shows").toEqual([x.id, true, true]);
  expect(p.question, "390: the question heading on the first screen").toBeLessThanOrEqual(p.vh);
  expect(p.answers[0], "390: the first answer above the action bar").toBeLessThanOrEqual(p.barTop);
  expect(p.scrollW).toBeLessThanOrEqual(p.vw);
  await audit(page, "check-mismatch 390");

  // ---- tablets: no sideways scroll, the pair side by side with its line, the answers full size
  for (const w of [768, 1024]) {
    await page.setViewportSize({ width: w, height: 1024 });
    const t = await mismatchBoxes(page);
    test.info().annotations.push({
      type: `mismatch-${w}`,
      description: JSON.stringify(t),
    });
    await page.screenshot({ path: test.info().outputPath(`mismatch-${w}.png`) });
    expect(t.scrollW, `${w}: no sideways scroll`).toBeLessThanOrEqual(t.vw);
    expect(t.pair, `${w}: the receipt and the chat side by side`).toHaveLength(2);
    for (const col of t.pair) expect(col, `${w}: each side readable`).toBeGreaterThanOrEqual(180);
    expect(t.connectors, `${w}: the pen's line`).toBe(1);
    for (const x of t.rings) expect([x.id, x.fits, x.visible], `${w}: ring fits and shows`).toEqual([x.id, true, true]);
    for (const b of t.answers) expect(b, `${w}: answers above the bar`).toBeLessThanOrEqual(t.barTop);
  }
  await page.setViewportSize({ width: 768, height: 1024 });
  await audit(page, "check-mismatch 768");

  // ---- answer: the receipt's side of each difference, then the numbers
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(actionBar(page).getByRole("button", { name: "Continue" })).toBeDisabled();
  for (let i = 0; i < 4 && (await checkPage(page)) === "mismatch"; i++) await pickMismatchSide(page, "receipt");
  await expect(page).toHaveURL(/\?q=numbers$/);
  const numbers = page.locator('section[data-beat="numbers"]:visible');
  await expect(numbers.getByRole("heading", { level: 1 })).toHaveText("Check the numbers");
  await expect(actionBar(page)).toContainText(/Question 2 of 3/);
  const rows = numbers.locator(".hs-table tbody tr:has(th[scope=row])");
  expect(await rows.count()).toBeGreaterThan(3);
  for (let i = 0; i < (await rows.count()); i++) await expect(rows.nth(i).getByRole("button", { name: /^Edit / })).toHaveCount(1);
  await expect(numbers.getByText("Using ₹49,999 from your receipt. The chat said ₹50,000; your report page says so.")).toBeVisible();
  await expect(
    actionBar(page).getByRole("button", {
      name: "Yes, these match my receipt",
    }),
  ).toBeEnabled();
  // Edit opens the value in place
  await rows
    .nth(1)
    .getByRole("button", { name: /^Edit / })
    .click();
  await expect(numbers.getByRole("button", { name: "Save" })).toBeVisible();
  await numbers.getByRole("button", { name: "Cancel" }).click();
  await audit(page, "check-numbers 1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await audit(page, "check-numbers 390");
  await page.setViewportSize({ width: 1440, height: 900 });

  // ---- Back: the mismatch page with the answer kept
  await actionBar(page).getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\?q=mismatch$/);
  await expect(mismatch(page).getByRole("radio", { name: /, as on the receipt$/ })).toBeChecked();
  // and the browser's Forward and Back follow the pages (the bar's Back went back in history: numbers is ahead)
  await page.goForward();
  await expect(page).toHaveURL(/\?q=numbers$/);
  await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/\?q=mismatch$/);
  for (let i = 0; i < 4 && (await checkPage(page)) === "mismatch"; i++) await pickMismatchSide(page, "receipt");
  await expect(page).toHaveURL(/\?q=numbers$/);
  await actionBar(page).getByRole("button", { name: "Yes, these match my receipt" }).click();

  // ---- who you paid
  await expect(page).toHaveURL(/\?q=who$/);
  const who = page.locator('section[data-beat="suspects"]:visible');
  await expect(who.getByRole("heading", { level: 1 })).toHaveText("Who did you pay?");
  await expect(actionBar(page)).toContainText("Question 3 of 3");
  await expect(actionBar(page).getByRole("button", { name: "Make my report" })).toBeDisabled();
  const groups = who.getByRole("group", { name: /the scammer's\?$/ });
  expect(await groups.count()).toBeGreaterThan(2);
  for (let i = 0; i < (await groups.count()); i++) {
    await expect(groups.nth(i).getByRole("button", { name: /^Scammer's, / })).toHaveCount(1);
    await expect(groups.nth(i).getByRole("button", { name: /^Not the scammer's, / })).toHaveCount(1);
  }
  await audit(page, "check-who 1440");
  await page.setViewportSize({ width: 390, height: 844 });
  // two columns on a phone, each a 48 px target
  const pairBoxes = await groups
    .first()
    .getByRole("button")
    .evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), h: r.height, w: r.width })));
  expect(pairBoxes[0].top, "390: the two choices side by side").toBe(pairBoxes[1].top);
  for (const b of pairBoxes) expect(b.h).toBeGreaterThanOrEqual(48);
  await audit(page, "check-who 390");
  await page.setViewportSize({ width: 1440, height: 900 });
  // fix round 1: the bar's Back follows the real history entry. The browser's Back to the numbers, then the bar's
  // Back: the mismatch page (not the evidence step, not a stale entry)
  await page.goBack();
  await expect(page).toHaveURL(/\?q=numbers$/);
  await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveCount(1);
  await actionBar(page).getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\?q=mismatch$/);
  await expect(mismatch(page)).toHaveCount(1);
  // forward again, by the browser, to who you paid
  await page.goForward();
  await expect(page).toHaveURL(/\?q=numbers$/);
  await page.goForward();
  await expect(page).toHaveURL(/\?q=who$/);
  await expect(page.locator('section[data-beat="suspects"]:visible')).toHaveCount(1);
  await answerCheck(page);
  await actionBar(page).getByRole("button", { name: "Make my report" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));

  // ---- reduced motion: the pen shows at once, nothing animates
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url("mismatch"));
  await expect(mismatch(page).locator(".pair svg.connector")).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getAnimations().length), "no animation under reduced motion").toBe(0);
});

test.describe("Indonesia", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  test("Check, Indonesia: no mismatch, two questions; both receipts on the numbers page; the walk ends on the report", async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const id = await startDemo(page, "Indonesia");
    await demoFilesReady(page, 3);
    await extract(page, id);
    expect(await checkPage(page)).toBe("numbers");
    await expect(actionBar(page)).toContainText("Question 1 of 2");
    await expect(page.locator(".rail-subs:visible li")).toHaveText(["The numbers", "Who you paid"]);
    const numbers = page.locator('section[data-beat="numbers"]:visible');
    // the two transfers, each from its own receipt, and both screenshots under "Where these came from"
    await expect(numbers.locator("tr.grp")).toHaveText(["Transfer 1", "Transfer 2"]);
    await expect(numbers.locator(".numbers-src .shot img")).toHaveCount(2);
    await audit(page, "check-id-numbers 1440");
    await page.setViewportSize({ width: 390, height: 844 });
    await audit(page, "check-id-numbers 390");
    await page.setViewportSize({ width: 1440, height: 900 });
    await answerCheck(page);
    await expect(actionBar(page)).toContainText("Question 2 of 2");
    await actionBar(page).getByRole("button", { name: "Make my report" }).click();
    await page.waitForURL(new RegExp(`/case/${id}/report$`));
  });
});

// V3 final fix F2: a case whose chat names no scammer detail beyond the receipt's payee has no "Who you paid" page, so
// "The numbers" is the last question and its primary both confirms them and leaves for the report. The India sample
// case made into one on the device: the extraction's suspects dropped and the receipt's payee the chat's own, so the
// pages are the difference, then the numbers. The answers saved carry the confirmation, and a fresh load of ?q=numbers
// with the difference unanswered never reaches the report: the primary goes to the first open question.
test("Check, numbers last: the confirmation is saved with the answers, and an unanswered difference keeps the report shut", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  type Rec = { caseId: string; key: string; isMap: boolean; value: Record<string, unknown> };
  const x = (await idbGet<Rec>(page, "slots", [id, "extraction"]))!;
  const rc = (await idbGet<Rec>(page, "slots", [id, "receipts"]))! as unknown as { caseId: string; key: string; isMap: boolean; value: Array<{ fields: Record<string, { value: string }> }> };
  const result = x.value.result as Record<string, unknown>;
  rc.value[0].fields.payee = { ...rc.value[0].fields.payee, value: "rbi.safecustody@oksbi" };
  await idbPut(page, [
    { store: "slots", value: { ...x, value: { ...x.value, result: { ...result, suspects: [] } } } },
    { store: "slots", value: rc },
  ]);
  const numbersPrimary = () => actionBar(page).getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ });

  // every difference answered, then the numbers confirmed on the last page: the report, with the confirmation saved
  await page.goto(`/case/${id}/review?q=mismatch`);
  expect(await checkPage(page)).toBe("mismatch");
  await expect(page.locator(".rail-subs:visible li")).toHaveText(["What doesn't match", "The numbers"]);
  for (let i = 0; i < 4 && (await page.locator('section[data-beat="mismatch"]:visible').count()); i++) await pickMismatchSide(page, "receipt");
  expect(await checkPage(page)).toBe("numbers");
  await expect(actionBar(page)).toContainText("Question 2 of 2");
  await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveAttribute("data-state", "open");
  await numbersPrimary().click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  const saved = (await slot(page, id, "review")) as { confirmed: string[] };
  expect(saved.confirmed.length, "the numbers' confirmation is in the answers saved").toBeGreaterThan(0);
  // read again from the device, the numbers page is answered
  await page.goto(`/case/${id}/review?q=numbers`);
  await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveAttribute("data-state", "done");

  // the answers cleared on the device; a fresh load of ?q=numbers with the difference unanswered: no report
  await idbPut(page, [{ store: "slots", value: { caseId: id, key: "review", isMap: false, value: {} } }]);
  await page.goto(`/case/${id}/review?q=numbers`);
  expect(await checkPage(page)).toBe("numbers");
  await expect(page.locator('section[data-beat="numbers"]:visible')).toHaveAttribute("data-state", "open");
  await numbersPrimary().click();
  await expect(page).toHaveURL(new RegExp(`/case/${id}/review\\?q=mismatch$`));
  expect(await checkPage(page)).toBe("mismatch");
  await page.waitForTimeout(500);
  expect(page.url(), "never the report while a question is open").not.toMatch(/\/report$/);
  // the click's own answer is kept: the numbers are confirmed on the device
  await expect.poll(async () => ((await slot(page, id, "review")) as { confirmed?: string[] } | null)?.confirmed?.length ?? 0).toBeGreaterThan(0);
  expect((await localCase(page, id))?.status).toBe("report");
});
