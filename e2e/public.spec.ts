// V3 Task 3: the sample case chooser (/demo), the start page and My cases on the v3 shell (build/mockups-v3 demo.html,
// start.html, cases.html, petrol). The sample cases say "sample case" (ruling R1); the one petrol fill on each screen is
// its primary; a sealed case's dot is petrol, never green; every v3 check passes at 1440 and 390; nothing scrolls
// sideways at the tablet widths.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasSupabaseEnv, ownSession, seedCases, shareSession } from "./helpers/cases";
import { coveredByBars, v3Audit } from "./helpers/v3";

const PETROL = "rgb(12, 85, 99)";
const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function casesWithTwo(page: Page) {
  await page.goto("/cases");
  await seedCases(page);
  await page.reload();
}

for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const) {
  const phone = w <= 720;
  test.describe(`at ${w}`, () => {
    // a zone that suggests no country, so "Open my case" below only ever shows the validation errors
    test.use({ viewport: { width: w, height: h }, timezoneId: "Europe/London" });

    test("/demo: two sample cases, each with its own receipt stubs and an ink 'Start this case'; one primary, in the top bar", async ({ page }) => {
      await page.goto("/demo");
      await expect(page.getByRole("heading", { level: 1, name: "Try the sample case" })).toBeVisible();
      const cards = page.getByRole("main").getByRole("article");
      await expect(cards).toHaveCount(2);
      const [india, indonesia] = [cards.nth(0), cards.nth(1)];
      await expect(india.locator("[data-artefact]").filter({ hasText: "₹49,999.00" })).toHaveCount(1);
      await expect(indonesia.locator("[data-artefact]").filter({ hasText: "Rp 2.500.000" })).toHaveCount(1);
      await expect(indonesia.locator("[data-artefact]").filter({ hasText: "Rp 1.500.000" })).toHaveCount(1);
      for (const card of [india, indonesia]) {
        const go = card.getByRole("button", { name: /Start this case$/ });
        await expect(go).toBeEnabled({ timeout: 20_000 });
        await expect(go).toHaveClass(/(^|\s)btn-ink(\s|$)/);
        await expect(go).not.toHaveClass(/btn-primary/);
      }
      // the screen's one petrol fill: "I just got scammed" in the top bar
      await expect(page.locator(".btn-primary:visible")).toHaveCount(1);
      const cta = page.getByRole("banner").getByRole("link", { name: "I just got scammed" });
      await expect(cta).toHaveClass(/(^|\s)btn-primary(\s|$)/);
      await expect(cta).toHaveAttribute("href", "/start");
      await expect.poll(() => bg(cta)).toBe(PETROL);
      await expect(page.getByText(/demo case/i)).toHaveCount(0);
      await v3Audit(page, `demo ${w}`);
      expect(await coveredByBars(page), `demo ${w}`).toEqual([]);
    });

    test("/start: the shell, 'What happens next', the petrol 'Open my case' in the action bar, and every check", async ({ page }) => {
      await page.goto("/start");
      await expect(page.getByRole("heading", { level: 1, name: "Let's open your case" })).toBeVisible();
      const submit = page.locator(".actionbar").getByRole("button", { name: "Open my case" });
      await expect(submit).toBeEnabled({ timeout: 20_000 });
      await expect(submit).toHaveClass(/(^|\s)btn-primary(\s|$)/);
      // (it turns petrol from the disabled grey once hydrated: a 150 ms fill transition)
      await expect.poll(() => bg(submit)).toBe(PETROL);
      const steps = ["Add your WhatsApp chat and receipt", "Check what we found", "Get your report, sealed"];
      if (phone) {
        await expect(page.locator(".mstep")).toHaveText("New case, 3 questions");
        await expect(page.getByRole("link", { name: "HourSeal home" }).filter({ hasText: "HourSeal home" })).toBeHidden();
        // "What happens next" folds into a disclosure (never just hidden)
        const more = page.locator("details.casefile-m");
        await more.locator("summary").filter({ hasText: "What happens next" }).click();
        for (const s of steps) await expect(more.getByText(s, { exact: true })).toBeVisible();
        await more.locator("summary").click();
        // the answers are rows, at least 64 px tall
        for (const row of await page.locator("label.choice").all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(64);
      } else {
        await expect(page.locator(".mstep")).toBeHidden();
        const home = page.locator("nav.rail").getByRole("link", { name: "HourSeal home" });
        await expect(home).toBeVisible();
        await expect(home).toHaveAttribute("href", "/");
        const aside = page.getByRole("complementary", { name: "What happens next" });
        await expect(aside.getByRole("listitem")).toHaveCount(3);
        for (const s of steps) await expect(aside.getByText(s, { exact: true })).toBeVisible();
      }
      // Today / Yesterday / Earlier stays one radio group
      const days = page.getByRole("radiogroup", { name: "Which day did you pay?" });
      await expect(days.getByRole("radio")).toHaveCount(3);
      await expect(days.getByRole("radio", { name: "Today" })).toBeChecked();
      await expect(page.getByText("No name, phone number or email needed. Your case is stored on this phone.")).toBeVisible();
      await v3Audit(page, `start ${w}`);
      expect(await coveredByBars(page), `start ${w}`).toEqual([]);
      // validation errors still show, and focus goes to the first question (never a real case: no country is chosen)
      for (const c of ["India", "Indonesia"]) await expect(page.getByRole("radio", { name: c, exact: true })).not.toBeChecked();
      await submit.click();
      await expect(page.getByText("Choose where it happened")).toBeVisible();
      await expect(page.getByRole("radio", { name: "India", exact: true })).toBeFocused();
      await v3Audit(page, `start-errors ${w}`);
    });

    test("/cases with two sample cases: the facts per case, a petrol sealed dot, Open case and Delete per case", async ({ page }) => {
      await casesWithTwo(page);
      await expect(page.getByRole("heading", { level: 1, name: "My cases" })).toBeVisible();
      let items: Locator;
      if (phone) {
        await expect(page.getByRole("table")).toBeHidden();
        items = page.getByRole("main").getByRole("list", { name: "My cases" }).getByRole("listitem");
        await expect(items).toHaveCount(2);
        await expect(page.locator(".mstep")).toHaveText("My cases, on this phone");
      } else {
        const table = page.getByRole("table");
        await expect(table).toBeVisible();
        await expect(table.getByRole("columnheader")).toHaveText(["Case", "Opened", "Status", "Amount", "Actions"]);
        items = table.getByRole("row").filter({ has: page.getByRole("cell") });
        await expect(items).toHaveCount(2);
        const nav = page.getByRole("navigation", { name: "Sections" });
        await expect(nav.getByRole("link", { name: "My cases" })).toHaveAttribute("aria-current", "page");
        await expect(nav.getByRole("link", { name: "Sample cases" })).toHaveAttribute("href", "/demo");
        await expect(nav.getByRole("link", { name: "Check a seal" })).toHaveAttribute("href", "/#seal");
      }
      // newest first: India (sealed), then Indonesia (report ready)
      const [india, indonesia] = [items.nth(0), items.nth(1)];
      await expect(india).toContainText("India, 1930");
      await expect(india).toContainText("Sample case");
      await expect(india).toContainText("₹49,999");
      await expect(india).toContainText("se•••@okaxis");
      await expect(india).toContainText("Sealed");
      await expect(indonesia).toContainText("Indonesia, IASC");
      await expect(indonesia).toContainText("Rp 2.500.000");
      await expect(indonesia).toContainText("account ending 4105");
      await expect(indonesia).toContainText("Report ready");
      expect(await bg(india.locator(".status i"))).toBe(PETROL);
      for (const item of [india, indonesia]) {
        await expect(item.getByRole("link", { name: "Open case" })).toHaveClass(/(^|\s)btn-quiet(\s|$)/);
        const del = item.getByRole("button", { name: /^Delete this case/ });
        await expect(del).toBeVisible();
        if (phone) {
          const box = (await del.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(48);
          expect(box.height).toBeGreaterThanOrEqual(48);
        }
      }
      await expect(page.getByText("Deleting a case removes it, its files and its answers from this device. A pack you already sealed can still be checked from its link.")).toBeVisible();
      await expect(page.getByText(/demo case/i)).toHaveCount(0);
      await v3Audit(page, `cases ${w}`);
      expect(await coveredByBars(page), `cases ${w}`).toEqual([]);
      // Delete opens the existing dialog, flat, with the danger confirm
      await india.getByRole("button", { name: /^Delete this case/ }).click();
      const dialog = page.getByRole("dialog", { name: "Delete this case from this phone?" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button")).toHaveText(["Keep it", "Delete case"]);
      await expect(dialog.getByRole("button", { name: "Delete case" })).toHaveClass(/(^|\s)btn-danger(\s|$)/);
      await v3Audit(page, `cases-dialog ${w}`);
      await dialog.getByRole("button", { name: "Keep it" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(items).toHaveCount(2);
    });

    test("/cases empty: 'No cases yet.' and the one primary 'Open a new case'; no table", async ({ page }) => {
      await page.goto("/cases");
      await expect(page.getByText("No cases yet.")).toBeVisible();
      const cta = page.getByRole("link", { name: "Open a new case" });
      await expect(cta).toHaveCount(1);
      await expect(cta).toHaveClass(/(^|\s)btn-primary(\s|$)/);
      await expect(cta).toHaveAttribute("href", "/start");
      await expect(page.locator(".btn-primary:visible")).toHaveCount(1);
      await expect(page.getByRole("columnheader")).toHaveCount(0);
      await expect(page.getByRole("table")).toHaveCount(0);
      await v3Audit(page, `cases-empty ${w}`);
      expect(await coveredByBars(page), `cases-empty ${w}`).toEqual([]);
    });
  });
}

test.describe("/demo when a sample case cannot start", () => {
  test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
  ownSession();
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the error keeps its copy and its Try again, in the card that failed", async ({ page }) => {
    await shareSession(page);
    // no server row is made: the demo-case call is answered here
    await page.route("**/api/demo-case", (r) => r.fulfill({ status: 429, body: "{}" }));
    await page.goto("/demo");
    const india = page.getByRole("main").getByRole("article").first();
    const go = india.getByRole("button", { name: /Start this case$/ });
    await expect(go).toBeEnabled({ timeout: 20_000 });
    await go.click();
    const alert = india.getByRole("alert");
    await expect(alert).toContainText("Too many sample cases from this connection just now. Wait a few minutes and try again.");
    await expect(alert.locator(".icon")).toBeVisible();
    await page.unroute("**/api/demo-case");
    await page.route("**/api/demo-case", (r) => r.fulfill({ status: 500, body: "{}" }));
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect(india.getByRole("alert")).toContainText("We could not open the sample case. Try again in a moment.");
    await v3Audit(page, "demo-error 1440");
  });
});

test.describe("tablet widths", () => {
  for (const w of [768, 1024]) {
    test.describe(`${w}`, () => {
      test.use({ viewport: { width: w, height: 1000 }, timezoneId: "Asia/Kolkata" });

      test(`/demo, /start and /cases at ${w}: nothing scrolls sideways, the top bar keeps one row, My cases stays readable`, async ({ page }) => {
        for (const path of ["/demo", "/start"]) {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          expect(await noSideScroll(page), path).toBe(true);
          expect((await page.locator(".topbar:visible").boundingBox())!.height, path).toBeLessThanOrEqual(65);
        }
        await casesWithTwo(page);
        // below the case file width the table is the stacked list (the table needs the full column)
        const list = page.getByRole("main").getByRole("list", { name: "My cases" });
        await expect(list.getByRole("listitem")).toHaveCount(2);
        await expect(page.getByRole("table")).toBeHidden();
        expect(await noSideScroll(page), "/cases").toBe(true);
        expect((await page.locator(".topbar:visible").boundingBox())!.height, "/cases").toBeLessThanOrEqual(65);
        await v3Audit(page, `cases ${w}`);
      });
    });
  }
});
