// Task 10a: landing, start, case home (clock + 1930 / IASC panel + progress rail), my cases, a11y and 320 px.
// Uses the real dev Supabase (anonymous sessions + cases rows), cleaned up with the service role.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { deadline } from "../src/lib/playbooks/deadlines";
import { formatDayTime } from "../src/lib/case/format";
import { wallTimeNow } from "../src/lib/case/clock";
import { admin, awaitOpenedCase, cleanupCases, hasSupabaseEnv, localCase, openCase, ownSession, shareSession } from "./helpers/cases";
import { contrastFailures } from "./helpers/contrast";

test.afterAll(async () => {
  await cleanupCases();
});

test("landing renders and primary CTA goes to /start", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Just been scammed? The next hour matters." })).toBeVisible();
  await expect(page.getByText("The AI never sees your account numbers")).toBeVisible();
  await expect(page.getByText("Your files stay on your phone")).toBeVisible();
  await expect(page.getByText("Nothing is filed without you")).toBeVisible();
  await expect(page.getByRole("link", { name: "Try the demo case" })).toHaveAttribute("href", "/demo");
  // why now, sourced; the closing section repeats the same one action (no second primary)
  await expect(page.getByTestId("why-now")).toHaveText("In Indonesia, 80% of scam victims report after 12 hours. The money moves within about an hour. (IASC figures, reported by Kontan)");
  await expect(page.getByRole("heading", { name: "Start while the hour is still running" })).toBeVisible();
  const ctas = page.getByRole("link", { name: "I just got scammed" });
  await expect(ctas).toHaveCount(2);
  for (const a of await ctas.all()) await expect(a).toHaveAttribute("href", "/start");
  await ctas.first().click();
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test.describe("landing clock on a phone (F5 M10, M11)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("the hero shows a compact clock reading 41:12, and the call to action stays above the fold", async ({ page }) => {
    await page.goto("/");
    const clock = page.getByTestId("hero-clock-compact");
    await expect(clock).toBeVisible();
    await expect(clock).toContainText("41:12");
    const cta = (await page.getByRole("link", { name: "I just got scammed" }).first().boundingBox())!;
    expect(cta.y + cta.height).toBeLessThanOrEqual(844);
    // the colon is pulled in (negative side margins), so it reads "41:12", not a spaced "41 : 12"
    const margins = await clock.locator("[data-colon]").evaluate((el) => [getComputedStyle(el).marginLeft, getComputedStyle(el).marginRight].map(parseFloat));
    for (const m of margins) expect(m).toBeLessThan(-3);
  });
});

test.describe("landing still", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test("the hero still matches the product: receipt value, checker reason, user confirmation, fixture values", async ({ page }) => {
    await page.goto("/");
    const still = page.getByRole("img", { name: /Example of the check screen/ });
    await expect(still).toBeVisible();
    await expect(still.getByText("Your receipt says ₹49,999. In the chat, you were asked for ₹50,000.")).toBeVisible(); // the Check screen's own words
    await expect(still.getByText("₹49,999.00")).toHaveCount(2); // the receipt crop and the field value
    await expect(still.getByText("₹50,000", { exact: true })).toBeVisible(); // the chat, as the other source
    await expect(still.getByText("Confirmed by you")).toBeVisible();
    await expect(still.getByText("Matches the screenshot")).toHaveCount(0);
    await expect(still.getByText("Rohan Verma")).toBeVisible();
    await expect(still.getByText("418297365012")).toHaveCount(2);
    await expect(still.getByText("[UPI-1]")).toBeVisible();
  });
});

test.describe("with Supabase", () => {
  test.use({ timezoneId: "Asia/Kolkata" }); // India cases in India time (a phone elsewhere switches the zone)
  test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
  ownSession();

  test("start → open my case creates an anonymous session, a cases row and a local case, and lands on /case/[id]", async ({ page }) => {
    const id = await openCase(page, "India", "I'm helping someone", { fresh: true }); // the real sign-in path
    const { data: row } = await admin().from("cases").select("id, owner, country, is_demo").eq("id", id).single();
    expect(row).toMatchObject({ id, country: "in", is_demo: false });
    const { data: u } = await admin().auth.admin.getUserById(row!.owner as string);
    expect(u.user?.is_anonymous).toBe(true);
    const local = await localCase(page, id);
    expect(local).toMatchObject({ id, country: "in", role: "family", isDemo: false, status: "evidence" });
    expect(typeof local!.tz).toBe("string");
    expect(Number.isNaN(Date.parse(local!.openedAt as string))).toBe(false);
    // the scam time defaults to "now": within a couple of minutes of opening
    expect(Math.abs(Date.parse(local!.scamAt as string) - Date.parse(local!.openedAt as string))).toBeLessThan(120_000);
  });

  test("start stores exactly the scam time shown, and the default keeps up with the clock", async ({ page }) => {
    await shareSession(page);
    await page.clock.install();
    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
    const time = page.getByLabel("When did you pay the scammer?");
    const before = await time.inputValue();
    await page.clock.fastForward("03:00");
    await expect(time).not.toHaveValue(before);
    const shown = await time.inputValue();
    await expect(page.getByText(/^Today, \d{1,2}:\d{2} (AM|PM)$/)).toBeVisible();
    await page.locator("label").filter({ has: page.getByText("India", { exact: true }) }).click();
    await page.getByRole("button", { name: "Open my case" }).click();
    const id = await awaitOpenedCase(page);
    const local = (await localCase(page, id))!;
    expect(wallTimeNow(local.tz as string, new Date(local.scamAt as string))).toBe(shown);
  });

  test("start: 'Earlier' takes a date and a time, and the case stores exactly that", async ({ page }) => {
    await shareSession(page, true); // its own session: the shared one's case-opening budget is spent by the other tests
    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByText("Three quick questions, then we'll show you the one next thing to do.")).toBeVisible();
    // the three questions: where, who, when (the time zone is a collapsed line, not a question)
    await expect(page.getByRole("group", { name: "Where did it happen?" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Who is this for?" })).toBeVisible();
    await expect(page.getByLabel("When did you pay the scammer?")).toBeVisible();
    await expect(page.getByLabel("Your time zone")).toBeHidden();
    await page.locator("label").filter({ has: page.getByText("India", { exact: true }) }).click();
    await page.getByRole("radiogroup", { name: "Which day did you pay?" }).getByText("Earlier").click();
    await page.getByLabel("Date you paid").fill("2026-11-20");
    await page.getByLabel("When did you pay the scammer?").fill("21:41");
    await expect(page.getByText("Fri 20 Nov, 9:41 PM")).toBeVisible();
    await page.getByRole("button", { name: "Open my case" }).click();
    const id = await awaitOpenedCase(page);
    const local = (await localCase(page, id))!;
    expect(local.scamAt).toBe("2026-11-20T16:11:00.000Z");
    expect(local.scamAtSource).toBe("user");
    // long ago: the case home says so, and what still works
    const hero = page.locator('[data-clock="hero"]');
    await expect(hero).toHaveAttribute("data-phase", "after");
    await expect(hero.getByRole("timer")).toHaveText(/^\d+ d \d+ h$/);
    await expect(hero.getByText("since you paid", { exact: true })).toBeVisible();
    await expect(hero.getByText(/^The first hour has passed\. What still works: 1930 can still ask your bank/)).toBeVisible();
  });

  test("a rounded-up scam time (a little ahead of now) is today, not yesterday", async ({ page }) => {
    await shareSession(page);
    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
    const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    const ahead = wallTimeNow(tz, new Date(Date.now() + 30 * 60_000));
    test.skip(ahead < wallTimeNow(tz), "crosses midnight");
    await page.getByLabel("When did you pay the scammer?").fill(ahead);
    await expect(page.getByText(/^Today, /)).toBeVisible();
    await expect(page.getByText(/^Yesterday, /)).toHaveCount(0);
    await page.locator("label").filter({ has: page.getByText("India", { exact: true }) }).click();
    await page.getByRole("button", { name: "Open my case" }).click();
    const id = await awaitOpenedCase(page);
    const local = (await localCase(page, id))!;
    // clamped to the moment the case was opened: the clock starts near zero, not at ~24 h
    expect(Math.abs(Date.parse(local.scamAt as string) - Date.parse(local.openedAt as string))).toBeLessThan(5_000);
    // the golden hour counts down from the full hour
    await expect(page.getByRole("timer")).toHaveText(/^(60:00|59:\d{2})$/);
    await expect(page.getByText("left in the golden hour", { exact: true })).toBeVisible();
  });

  test('case home shows the clock and the India 1930 panel; "I\'ve called 1930" hides it and persists calledAt', async ({ page }) => {
    const id = await openCase(page, "India");
    const clock = page.getByRole("timer");
    await expect(clock).toBeVisible();
    await expect(clock).toHaveText(/\d{2}:\d{2}/);
    const first = await clock.textContent();
    await expect.poll(() => clock.textContent(), { timeout: 3_000 }).not.toBe(first); // the seconds tick
    await expect(page.getByRole("heading", { name: "Call 1930 now" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Call 1930/ })).toHaveAttribute("href", "tel:1930");
    await expect(page.getByRole("list", { name: "Your progress" }).getByRole("listitem")).toHaveCount(4);
    await expect(page.getByRole("link", { name: "Add your evidence" })).toHaveAttribute("href", `/case/${id}/evidence`);

    // before the call: the portal rule, no countdown
    await expect(page.getByText("Register on the portal within 24 hours of your 1930 call", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "I've called 1930" }).click();
    await expect(page.getByRole("heading", { name: "Call 1930 now" })).toHaveCount(0);
    await expect(page.getByText(/You called 1930 at/)).toBeVisible();
    // after the call: an absolute deadline that only counts down, and where it counts from
    await expect(page.getByText(/^Register on the portal by \d{1,2}:\d{2} (AM|PM) tomorrow · (24 h|23 h 5\d m) left$/)).toBeVisible();
    await expect(page.getByText(/^The 24 hours count from your call at \d{1,2}:\d{2} (AM|PM)\.$/)).toBeVisible();
    const local = await localCase(page, id);
    expect(Number.isNaN(Date.parse(local!.calledAt as string))).toBe(false);
    await page.reload();
    await expect(page.getByText(/You called 1930 at/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Call 1930 now" })).toHaveCount(0);
  });

  test("Indonesia case home shows the IASC panel", async ({ page }) => {
    await openCase(page, "Indonesia");
    await expect(page.getByRole("heading", { name: "Report to IASC within the hour" })).toBeVisible();
    await expect(page.getByRole("link", { name: /IASC website/ })).toHaveAttribute("href", "https://iasc.ojk.go.id");
    await expect(page.getByRole("heading", { name: "Call 1930 now" })).toHaveCount(0);
  });

  test("my cases lists the case with deadlines and deletes it via the dialog", async ({ page }) => {
    const id = await openCase(page, "India");
    const local = (await localCase(page, id))!;
    await page.goto("/cases");
    await expect(page.getByText("Your files and answers are only on this phone.")).toBeVisible();
    const item = page.getByRole("article", { name: /India · 1930/ });
    await expect(item).toBeVisible();
    // before the 1930 call the portal's 24 hours have not started: no countdown, only the rule
    await expect(item.getByText("Register on the portal within 24 hours of your 1930 call", { exact: true })).toBeVisible();
    const due = deadline(local.scamAt as string, { workingDays: 3 }, local.tz as string);
    await expect(item.getByText(new RegExp(`^Send the letter to your bank by ${formatDayTime(due.toISOString(), local.tz as string)} · \\d+ days( \\d+ h)? left$`))).toBeVisible();

    // Open is the one filled action; Delete is a quiet text link
    await expect(item.getByRole("link", { name: "Open case" })).toHaveClass(/(^|\s)bg-accent(\s|$)/);
    await expect(item.getByRole("button", { name: /Delete/ })).not.toHaveClass(/bg-|border-line/);
    await expect(item.getByRole("button", { name: /Delete/ })).toHaveText("Delete");

    await item.getByRole("button", { name: /Delete/ }).click();
    const dialog = page.getByRole("dialog", { name: "Delete this case from this phone?" });
    await expect(dialog).toBeVisible();
    // "Keep it" comes first, the destructive action second
    await expect(dialog.getByRole("button")).toHaveText(["Keep it", "Delete case"]);
    await dialog.getByRole("button", { name: "Keep it" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(item).toBeVisible();
    await item.getByRole("button", { name: /Delete/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete case" }).click();
    await expect(item).toHaveCount(0);
    await expect(page.getByText("No cases yet.")).toBeVisible();
    expect(await localCase(page, id)).toBeNull();
  });
});

test("my cases tells cases apart: the amount and the masked UPI ID from this device", async ({ page }) => {
  const id = await openCase(page, "India");
  // a receipt read on the device (before the AI step): the card shows how much and to whom, masked
  await page.evaluate(
    (caseId) =>
      new Promise<void>((res, rej) => {
        const req = indexedDB.open("goldenhour");
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction("slots", "readwrite");
          tx.objectStore("slots").put({ caseId, key: "receipts", isMap: false, value: [{ fileId: "r1", fields: { amount: { value: "49999.00" }, payee: { value: "rbi.safecustody@oksbi" } } }] });
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
      }),
    id,
  );
  await page.goto("/cases");
  const item = page.getByRole("article").filter({ has: page.locator(`a[href="/case/${id}"]`) });
  await expect(item.getByTestId("case-summary")).toHaveText("₹49,999 to rb•••@oksbi");
  await expect(item).not.toContainText("rbi.safecustody");
});

test.describe("phone in another zone", () => {
  test.use({ timezoneId: "Asia/Jakarta" });
  test("choosing India on a phone set to Jakarta time uses India time and says so", async ({ page }) => {
    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
    await page.locator("label").filter({ has: page.getByText("India", { exact: true }) }).click();
    await expect(page.getByText("Using India time (IST). Change it if you paid from elsewhere.")).toBeVisible();
    // the time zone is one collapsed line ("Times in India (Kolkata) · Change"), opened only to change it
    await expect(page.getByText("Times in India (Kolkata)")).toBeVisible();
    await expect(page.getByLabel("Your time zone")).toBeHidden();
    await page.getByRole("button", { name: "Change the time zone" }).click();
    await expect(page.getByLabel("Your time zone")).toHaveValue("Asia/Kolkata");
    await page.locator("label").filter({ has: page.getByText("Indonesia", { exact: true }) }).click();
    await expect(page.getByLabel("Your time zone")).toHaveValue("Asia/Jakarta");
    await expect(page.getByText("Times in Indonesia, western (Jakarta)")).toBeVisible();
    await expect(page.getByText("Using India time (IST)")).toHaveCount(0);
  });
});

test("unknown case id shows the not-on-this-device state", async ({ page }) => {
  await page.goto("/case/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "This case isn't on this device" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: /Open a new case/ })).toHaveAttribute("href", "/start");
});

test("my cases empty state", async ({ page }) => {
  await page.goto("/cases");
  await expect(page.getByText("No cases yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "I just got scammed" })).toHaveAttribute("href", "/start");
});

async function audit(page: Page, label: string) {
  await page.waitForTimeout(400); // let transitions settle
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await contrastFailures(page), label).toEqual([]);
}

for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const) {
  test.describe(`a11y ${w}`, () => {
    test.use({ viewport: { width: w, height: h } });
    ownSession();

    test(`a11y: axe 0 violations + contrast sweep on landing, start, my cases (empty) at ${w}`, async ({ page }) => {
      await page.goto("/");
      await audit(page, "landing");
      await page.goto("/start");
      await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
      await audit(page, "start");
      await page.getByRole("button", { name: "Open my case" }).click(); // validation errors state
      await expect(page.getByText("Choose where it happened")).toBeVisible();
      await audit(page, "start-errors");
      await page.goto("/cases");
      await expect(page.getByText("No cases yet.")).toBeVisible();
      await audit(page, "cases-empty");
      await page.goto("/case/00000000-0000-4000-8000-000000000000");
      await expect(page.getByRole("heading", { name: "This case isn't on this device" })).toBeVisible();
      await audit(page, "case-missing");
    });

    test(`a11y: axe 0 violations + contrast sweep on case home and my cases at ${w}`, async ({ page }) => {
      test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
      await openCase(page, "India");
      await expect(page.getByRole("heading", { name: "Call 1930 now" })).toBeVisible();
      await audit(page, "case-in");
      await page.getByRole("button", { name: "I've called 1930" }).click();
      await audit(page, "case-in-called");
      await page.goto("/cases");
      await expect(page.getByRole("article").first()).toBeVisible();
      await audit(page, "cases");
      await page.getByRole("article").first().getByRole("button", { name: /Delete/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await audit(page, "cases-dialog");
      await page.keyboard.press("Escape");
      await openCase(page, "Indonesia");
      await audit(page, "case-id");
    });
  });
}

test.describe("dark theme", () => {
  test.use({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  ownSession();
  test("a11y: axe 0 violations + contrast sweep in the dark theme", async ({ page }) => {
    await page.goto("/");
    await audit(page, "landing-dark");
    await page.goto("/start");
    await expect(page.getByRole("button", { name: "Open my case" })).toBeEnabled({ timeout: 20_000 });
    await audit(page, "start-dark");
    await page.goto("/cases");
    await expect(page.getByText("No cases yet.")).toBeVisible();
    await audit(page, "cases-empty-dark");
    if (hasSupabaseEnv) {
      await openCase(page, "India");
      await expect(page.getByRole("heading", { name: "Call 1930 now" })).toBeVisible();
      await audit(page, "case-in-dark");
    }
  });
});

test.describe("320 px", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  ownSession();
  test("no horizontal scroll at 320px", async ({ page }) => {
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    for (const path of ["/", "/start", "/cases", "/case/00000000-0000-4000-8000-000000000000"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await noScroll(), path).toBe(true);
    }
    if (hasSupabaseEnv) {
      await openCase(page, "India");
      await expect(page.getByRole("heading", { name: "Call 1930 now" })).toBeVisible();
      expect(await noScroll(), "case home").toBe(true);
      await page.goto("/cases");
      await expect(page.getByRole("article").first()).toBeVisible();
      expect(await noScroll(), "cases").toBe(true);
    }
  });
});
