// V3 Task 4: the case home (the golden-hour dial, the 1930 call block, the next step, What's due) and the Evidence
// screen (the drop zone, the files, who you are, What the AI sees, the action bar) on the sample cases, against the
// local production build. No seal is made here. Run with --workers=1.
import { expect, test, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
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

test("the sample files arriving slowly: the status line, then the two file rows (Review Focus 8)", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/demo/in-chat.zip", async (r) => {
    await new Promise((res) => setTimeout(res, 3_000));
    await r.continue();
  });
  await startDemo(page, "India");
  const status = page.getByRole("status").filter({ hasText: "Adding the sample chat and receipts to this case…" });
  await expect(status).toBeVisible();
  await expect(page.getByRole("list", { name: "Your files" })).toHaveCount(0);
  await demoFilesReady(page, 2);
  await expect(status).toHaveCount(0);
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
