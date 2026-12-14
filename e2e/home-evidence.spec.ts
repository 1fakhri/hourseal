// V3 Task 4: the case home (the golden-hour dial, the 1930 call block, the next step, What's due) and the Evidence
// screen (the drop zone, the files, who you are, What the AI sees, the action bar) on the sample cases, against the
// local production build. No seal is made here. Run with --workers=1.
import { expect, test, type Page } from "@playwright/test";
import { SEEDED, hasSupabaseEnv, ownSession, seedCases } from "./helpers/cases";
import { cleanupCoreCases, demoFilesReady, startDemo } from "./helpers/coreLoop";
import { coveredByBars, v3Audit } from "./helpers/v3";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

const HOME_ROWS = ["For", "Reporting to", "Paid at", "Time zone", "Amount", "Paid to"];

async function noSideScroll(page: Page, label: string) {
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((el) => (el as HTMLElement).checkVisibility?.() && el.getBoundingClientRect().right > window.innerWidth + 0.5)
      .slice(-3)
      .map((el) => `${el.tagName}.${String((el as HTMLElement).className).slice(0, 50)} ${Math.round(el.getBoundingClientRect().right)}`),
  );
  expect(wide, `${label}: wider than the screen`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label).toBe(true);
}

/** The case file's row labels, from the pane (from 1181 px) or the "Case details" disclosure (below). */
async function caseFileLabels(page: Page): Promise<string[]> {
  const w = page.viewportSize()!.width;
  if (w > 1180) return page.locator(".app-aside:visible .casefile dt").allInnerTexts();
  const d = page.locator("details.casefile-m:visible");
  await d.locator("summary").click();
  await expect(d).toHaveAttribute("open", "");
  const labels = await d.locator("dt").allInnerTexts();
  await d.locator("summary").click();
  return labels;
}

async function checkEvidence(page: Page, w: number) {
  const list = page.getByRole("list", { name: "Your files" });
  for (const name of ["in-chat.zip", "in-receipt.png"]) {
    const row = list.getByRole("listitem").filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("button", { name: new RegExp(`^Fingerprint saved for ${name.replace(".", "\\.")}$`) })).toBeVisible();
    await expect(row.locator(".ftype svg")).toHaveCount(1);
  }
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toHaveClass(/(^|\s)btn-line(\s|$)/);
  // who you are: two answers side by side, one under the other on a phone
  const who = page.getByRole("group", { name: "Who are you in this chat?" });
  const cols = await who.locator(".choice-row").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(cols).toBe(w <= 720 ? 1 : 2);
  // What the AI sees: the labels arrive
  const ai = page.getByRole("region", { name: "What the AI sees" });
  await ai.scrollIntoViewIfNeeded();
  await expect(ai).toHaveAttribute("data-state", "done", { timeout: 15_000 });
  await expect(ai.locator(".compare .lbl").first()).toBeVisible();
  // the action bar: Back, the time it takes (hidden on a phone), the one primary
  const bar = page.locator(".actionbar:visible");
  const extract = bar.getByRole("button", { name: "Extract the details" });
  await expect(extract).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await expect(bar.getByRole("link", { name: "Back" })).toHaveAttribute("href", /\/case\/[0-9a-f-]{36}$/);
  if (w > 720) await expect(bar.getByText("This takes about 10 seconds.")).toBeVisible();
  else {
    // the full-width sticky bar at the foot of the screen
    await expect(bar).toHaveCSS("position", "sticky");
    const box = (await bar.boundingBox())!;
    expect(Math.round(box.width)).toBe(w);
    expect(box.y + box.height).toBeGreaterThan(844 - 2);
    expect(box.y + box.height).toBeLessThanOrEqual(844 + 1);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await v3Audit(page, `evidence ${w}`);
  expect(await coveredByBars(page), `evidence ${w}: under the bars`).toEqual([]);
}

async function checkHome(page: Page, id: string, w: number) {
  await page.goto(`/case/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Call 1930 now. Your bank can still hold the money." })).toBeVisible();
  // the dial's centre and the top bar's pie read the same minutes
  const centre = page.locator(".dial-c b");
  await expect(centre).toHaveText(/^\d{1,2}:\d{2}$/);
  const [dial, pie] = await Promise.all([centre.innerText(), page.locator(".topbar:visible .clock-mini b").innerText()]);
  expect(Math.abs(Number(dial.split(":")[0]) - Number(pie.split(":")[0]))).toBeLessThanOrEqual(1);
  await expect(page.locator(".dial svg line")).toHaveCount(60);
  // the call block
  const block = page.locator(".call-block");
  await expect(block.getByText("National cyber-fraud helpline")).toBeVisible();
  await expect(block.getByRole("link", { name: "Call 1930" })).toHaveAttribute("href", "tel:1930");
  await expect(block.getByRole("button", { name: "I've called 1930" })).toHaveClass(/(^|\s)btn-quiet(\s|$)/);
  expect(await caseFileLabels(page)).toEqual(HOME_ROWS);
  const due = page.locator("section", { has: page.getByRole("heading", { name: "What's due" }) }).locator("ul.steplist > li");
  await expect(due).toHaveCount(2);
  await expect(due.nth(0)).toContainText("Register on the portal within 24 hours of your 1930 call");
  await expect(due.nth(1)).toContainText("Send the letter to your bank by");
  await v3Audit(page, `case-home ${w}`);
  expect(await coveredByBars(page), `case-home ${w}: under the bars`).toEqual([]);
}

for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const)
  test(`India sample case: evidence, then the case home, at ${w}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: w, height: h });
    const id = await startDemo(page, "India");
    await demoFilesReady(page, 2);
    await checkEvidence(page, w);
    await checkHome(page, id, w);
  });

test("Indonesia sample case home: the IASC panel replaces the call block", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  await page.goto(`/case/${id}`);
  const panel = page.locator("section[aria-labelledby=iasc-title]");
  await expect(panel).toHaveClass(/(^|\s)call-block(\s|$)/);
  await expect(panel.getByRole("link", { name: /^Open the IASC website/ })).toHaveClass(/(^|\s)btn-line(\s|$)/);
  await expect(page.locator(".call-block .phone-num")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toContain("1930");
  await expect(page.getByRole("link", { name: "Add your evidence" })).toHaveClass(/(^|\s)btn-primary(\s|$)/);
  await v3Audit(page, "case-home-id 1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await v3Audit(page, "case-home-id 390");
  expect(await coveredByBars(page), "case-home-id 390").toEqual([]);
});

// Review Focus 8 ("files listed first, then a status line"), read against the loader (lib/demo/files.ts loadSamples and
// EvidenceScreen addSamples): every sample is built first (the chat zip's download, the receipts drawn), only then are
// they added, and the receipt reader starts only once a receipt row is listed. So, with the chat held 3 s: the
// "Adding…" line covers the wait alone; the two rows arrive together as it goes (never on screen with it); and only after
// the rows does any row's status line ("Reading…", the receipt reader) or a reader download start. The "Adding…" line
// itself can never follow the rows: it shows only while the list is empty (see the task-4 report, Fix round 1).
test("the sample files arriving slowly: the Adding line alone, then both rows at once, then their status lines (Review Focus 8)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    type W = { __t: Record<string, number>; __overlap: boolean; __ocrAt: number[] };
    const w = window as unknown as W;
    w.__t = {};
    w.__overlap = false;
    w.__ocrAt = [];
    new PerformanceObserver((l) => {
      for (const en of l.getEntries()) if (/\/(tesseract|tessdata)\//.test(en.name)) w.__ocrAt.push(en.startTime);
    }).observe({ type: "resource", buffered: true });
    const once = (k: string) => (w.__t[k] ??= performance.now());
    const check = () => {
      if (!location.pathname.endsWith("/evidence")) return;
      const adding = [...document.querySelectorAll("[role=status]")].some((el) => el.textContent?.includes("Adding the sample chat"));
      const rows = document.querySelectorAll('ul[aria-label="Your files"] > li').length;
      const rowStatus = [...document.querySelectorAll('ul[aria-label="Your files"] > li')].some((li) =>
        /Reading|receipt reader/.test(li.textContent ?? ""),
      );
      if (adding) once("adding");
      if (rows >= 1) once("row1");
      if (rows >= 2) once("row2");
      if (w.__t.adding !== undefined && !adding) once("addingGone");
      if (rowStatus) once("rowStatus");
      if (adding && rows > 0) w.__overlap = true;
    };
    new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.route("**/demo/in-chat.zip", async (r) => {
    await new Promise((res) => setTimeout(res, 3_000));
    await r.continue();
  });
  await startDemo(page, "India");
  await demoFilesReady(page, 2);
  const { t, overlap, ocrAt } = await page.evaluate(() => {
    const w = window as unknown as { __t: Record<string, number>; __overlap: boolean; __ocrAt: number[] };
    return { t: w.__t, overlap: w.__overlap, ocrAt: w.__ocrAt };
  });
  test.info().annotations.push({ type: "focus8-timeline", description: JSON.stringify({ ...t, ocr: ocrAt[0] }) });
  // the wait: the Adding line alone, for (about) the whole held download
  expect(t.adding, "the Adding line showed").toBeGreaterThan(0);
  expect(t.row1 - t.adding, "no row during the held chat download").toBeGreaterThan(2_500);
  // then both rows together, the Adding line gone with them and never beside them
  expect(overlap, "the Adding line and a row on screen together").toBe(false);
  expect(t.addingGone, "the Adding line went").toBeLessThanOrEqual(t.row1 + 50);
  expect(t.row2 - t.row1, "the two rows arrive together (built first, then added)").toBeLessThan(1_500);
  // then the rows' own status lines and the reader download, never before the rows
  expect(t.rowStatus, "a row's status line showed").toBeGreaterThan(0);
  expect(t.rowStatus, "a row's status line before the rows were listed").toBeGreaterThanOrEqual(t.row1);
  expect(ocrAt.length, "the receipt was read on the device").toBeGreaterThan(0);
  expect(Math.min(...ocrAt), "the reader download starts after the rows are listed").toBeGreaterThanOrEqual(t.row1);
});

// Fix round 1: on a phone the rail is hidden, so Report and Seal each keep a visible way home: the report's action bar
// has Back (V3 T6); Seal has no action bar yet, so its header keeps "Back to your case" (StepHeader back, opt-in).
test("Report and Seal at 390: a visible way back to the case home", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/cases");
  await seedCases(page);
  for (const [id, step] of [
    [SEEDED.in, "report"],
    [SEEDED.in, "pack"],
    [SEEDED.id, "report"],
  ] as const) {
    await page.goto(`/case/${id}/${step}`);
    const back = step === "report" ? page.locator(".actionbar:visible").getByRole("link", { name: "Back" }) : page.getByRole("link", { name: "Back to your case" });
    await expect(back, `${step}`).toBeVisible({ timeout: 20_000 });
    await expect(back).toHaveAttribute("href", `/case/${id}`);
    const box = (await back.boundingBox())!;
    expect(box.height, `${step}: a 48 px target`).toBeGreaterThanOrEqual(47.5);
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/case/${id}$`));
  }
});

test("tablet widths: home and evidence keep their proportions and the case file stays reachable", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1024, height: 900 });
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  for (const w of [768, 1024]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(`/case/${id}/evidence`);
    await demoFilesReady(page, 2);
    await noSideScroll(page, `evidence ${w}`);
    await expect(page.locator("details.casefile-m:visible summary")).toBeVisible();
    await page.goto(`/case/${id}`);
    const dial = (await page.locator(".dial").boundingBox())!;
    expect(Math.round(dial.width), `dial ${w}`).toBe(220);
    expect(Math.round(dial.height), `dial ${w}`).toBe(220);
    const main = (await page.locator("main").boundingBox())!;
    const block = (await page.locator(".call-block").boundingBox())!;
    expect(block.x).toBeGreaterThanOrEqual(main.x - 1);
    expect(block.x + block.width).toBeLessThanOrEqual(main.x + main.width + 1);
    await noSideScroll(page, `case-home ${w}`);
    expect(await caseFileLabels(page)).toEqual(HOME_ROWS);
  }
});
