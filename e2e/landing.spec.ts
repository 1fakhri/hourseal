// V3 Task 2: the petrol landing (build/mockups-v3/color/c/landing.html). Eleven sections on their fields, the sourced
// figure exactly as fact-checked, one "I just got scammed" per region, the product crops at a readable size, the phone
// menu, the FAQ rows, and every v3 check (axe, contrast, no green in our own UI, no tabular figures, 48 px targets).
import { SAMPLE_VERIFY_ID } from "../src/lib/sample";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { coveredByBars, v3Audit } from "./helpers/v3";

const PETROL = "rgb(12, 85, 99)";
const TINT = "rgb(236, 244, 245)";
const NIGHT = "rgb(7, 58, 68)";
const WHITE = "rgb(255, 255, 255)";
const RED = "rgb(209, 41, 26)";
const ORDER = ["hero", "problem", "how", "catch", "report", "seal", "privacy", "never", "who", "faq", "closing"] as const;
const FIELD: Record<(typeof ORDER)[number], string> = {
  hero: PETROL,
  problem: TINT,
  how: WHITE,
  catch: NIGHT,
  report: WHITE,
  seal: TINT,
  privacy: WHITE,
  never: NIGHT,
  who: WHITE,
  faq: TINT,
  closing: WHITE,
};
const CTA = "I just got scammed";

const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
const section = (page: Page, name: string) => page.locator(`main > section[data-section="${name}"]`);

/** Scrolls the whole page once, so every shot that fades in on entering the viewport has entered it. */
async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.waitForTimeout(400);
}

test.describe("landing at 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("one H1 and the eleven sections in order, each on its field, never two neighbours the same", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1, name: "Just been scammed? The next hour matters." })).toBeVisible();
    const sections = page.locator("main > section");
    expect(await sections.evaluateAll((els) => els.map((e) => e.getAttribute("data-section")))).toEqual([...ORDER]);
    const fields: string[] = [];
    for (const name of ORDER) {
      const field = await bg(section(page, name));
      expect(field, name).toBe(FIELD[name]);
      fields.push(field);
    }
    for (let i = 1; i < fields.length; i++) expect(fields[i], `${ORDER[i - 1]} | ${ORDER[i]}`).not.toBe(fields[i - 1]);
    expect(await bg(page.locator("header.nav"))).toBe(PETROL);
    expect(await bg(page.getByRole("contentinfo"))).toBe(PETROL);
    // the browser chrome matches the petrol field; the landing keeps no scroll offset (it has no case head)
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0c5563");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop)).toBe("auto");
  });

  test("the sourced figure, exactly as fact-checked", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("blockquote[lang=id]")).toHaveText("“Penipuan itu setengah jam, satu jam sudah ke mana-mana.”");
    await expect(page.getByText("of scam victims who report to IASC in Indonesia do so after 12 hours.")).toBeVisible();
    await expect(page.getByText("more than 12 hours after they pay")).toHaveCount(0);
    await expect(page.getByText("OJK, Indonesia's financial services authority, quoted by Kontan, 17 Nov 2026")).toBeVisible();
    await expect(section(page, "problem").getByText(/741,545 reports IASC received from Nov 2024 to Oct 2026, reported by Kontan on 17 Nov 2026/)).toBeVisible();
    await expect(page.getByRole("img", { name: /^A 12-hour line\./ })).toBeVisible();
  });

  test("one 'I just got scammed' in each of nav, hero and closing; the hero's is white with petrol text and goes to /start", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: CTA })).toHaveCount(3);
    for (const region of [page.locator("header.nav"), section(page, "hero"), section(page, "closing")]) await expect(region.getByRole("link", { name: CTA })).toHaveCount(1);
    const hero = section(page, "hero").getByRole("link", { name: CTA });
    await expect(hero).toHaveAttribute("href", "/start");
    expect(await bg(hero)).toBe(WHITE);
    expect(await hero.evaluate((el) => getComputedStyle(el).color)).toBe(PETROL);
    // above the fold
    const box = (await hero.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    // "sample case" everywhere (ruling R1), each to /demo
    await expect(page.getByText(/demo case/i)).toHaveCount(0);
    const samples = page.getByRole("link", { name: "Try the sample case" });
    expect(await samples.count()).toBeGreaterThanOrEqual(3);
    for (const l of await samples.all()) await expect(l).toHaveAttribute("href", "/demo");
    await hero.click();
    await expect(page).toHaveURL(/\/start$/);
  });

  test("the nav's four links reach their sections; the footer's Check a seal goes to the seal section", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const links = nav.getByRole("link");
    await expect(links).toHaveText(["How it works", "Check a seal", "Privacy", "Questions"]);
    expect(await links.evaluateAll((els) => els.map((e) => e.getAttribute("href")))).toEqual(["#how", "#seal", "#privacy", "#faq"]);
    for (const id of ["how", "seal", "privacy", "faq"]) await expect(page.locator(`main > section#${id}`)).toHaveCount(1);
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Check a seal" })).toHaveAttribute("href", "/#seal");
    // ruling R2: the seal section's first spec row links the permanent sample pack's verify page
    const sample = page.locator("#seal dl.specs").getByRole("link", { name: "Check the sample seal" });
    await expect(sample).toHaveCount(1);
    await expect(sample).toHaveAttribute("href", `/verify/${SAMPLE_VERIFY_ID}`);
  });

  test("how it works: four product crops, each at least 340 px wide; the catch, the report tabs, the seal panes", async ({ page }) => {
    await page.goto("/");
    await scrollThrough(page);
    const shots = page.locator(".flow-shot img");
    await expect(shots).toHaveCount(4);
    for (const img of await shots.all()) {
      expect((await img.boundingBox())!.width).toBeGreaterThanOrEqual(340);
      expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    }
    // the catch: the check screen's crop on the night band
    await expect(section(page, "catch").getByRole("img", { name: /^The check screen: the receipt's ₹49,999\.00 and the chat's ₹50,000 ringed in red/ })).toBeVisible();
    // the report: India by default with its letter; Indonesia shows the IASC crop and its line
    const report = section(page, "report");
    const tabs = report.getByRole("tablist", { name: "Country" });
    await expect(tabs.getByRole("tab", { name: "India" })).toHaveAttribute("aria-selected", "true");
    await expect(report.getByRole("img", { name: /cybercrime\.gov\.in answers/ })).toBeVisible();
    await expect(report.getByRole("article", { name: "The first lines of the sample case's bank letter" })).toContainText("The Branch Manager, Kotak Mahindra Bank");
    await tabs.getByRole("tab", { name: "Indonesia" }).click();
    await expect(tabs.getByRole("tab", { name: "Indonesia" })).toHaveAttribute("aria-selected", "true");
    await expect(report.getByRole("img", { name: /IASC/ })).toBeVisible();
    await expect(report.getByRole("tabpanel").getByText("In Indonesia, one IASC form per account")).toBeVisible();
    // the seal: a petrol dot for the files that match, a red one for the edited receipt (no green)
    const dots = section(page, "seal").locator(".seal-pane .dot");
    await expect(dots).toHaveCount(2);
    expect(await bg(dots.nth(0))).toBe(PETROL);
    expect(await bg(dots.nth(1))).toBe(RED);
  });

  test("never: the recovery-scam phone is an artefact, the fee and the OTP ringed in pen", async ({ page }) => {
    await page.goto("/");
    const never = section(page, "never");
    const phone = never.locator("[data-artefact]");
    await expect(phone).toContainText("HourSeal Recovery Desk");
    await expect(phone.locator(".ringed")).toHaveText(["₹2,500", "OTP"]);
    await expect(phone.locator(".ringed svg.pen-ring[aria-hidden=true] path")).toHaveCount(4);
    await expect(never.getByText("Not us. HourSeal never asks for this.")).toBeVisible();
  });

  test("v3 audit and nothing under a bar at 1440", async ({ page }) => {
    await page.goto("/");
    await scrollThrough(page);
    await v3Audit(page, "landing 1440");
    expect(await coveredByBars(page)).toEqual([]);
  });
});

test.describe("landing at 390", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the nav keeps its CTA at 48 px; the menu opens the four links and Escape closes it", async ({ page }) => {
    await page.goto("/");
    const nav = page.locator("header.nav");
    const cta = nav.getByRole("link", { name: CTA });
    await expect(cta).toBeVisible();
    expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    const menu = nav.getByRole("button", { name: "Menu" });
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    expect((await menu.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
    await expect(links.first()).toBeHidden();
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(links).toHaveText(["How it works", "Check a seal", "Privacy", "Questions"]);
    for (const l of await links.all()) {
      await expect(l).toBeVisible();
      expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(links.first()).toBeHidden();
    await expect(menu).toBeFocused();
    // a link closes it too
    await menu.click();
    await links.filter({ hasText: "Questions" }).click();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  test("the hero shows the phone crop; the CTA is above the fold; the crops are at least 340 px wide", async ({ page }) => {
    await page.goto("/");
    const hero = section(page, "hero");
    await expect.poll(() => hero.locator(".hero-shot img").evaluate((i: HTMLImageElement) => i.currentSrc)).toContain("/landing/phone-case-home.png");
    const box = (await hero.getByRole("link", { name: CTA }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    await scrollThrough(page);
    for (const img of await page.locator(".flow-shot img").all()) expect((await img.boundingBox())!.width).toBeGreaterThanOrEqual(340);
  });

  test("FAQ rows are details at least 56 px high, the first open", async ({ page }) => {
    await page.goto("/");
    const rows = section(page, "faq").locator("details");
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toHaveAttribute("open", "");
    for (const row of (await rows.all()).slice(1)) await expect(row).not.toHaveAttribute("open", "");
    for (const s of await section(page, "faq").locator("summary").all()) expect((await s.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  });

  test("v3 audit and nothing under a bar at 390", async ({ page }) => {
    await page.goto("/");
    await scrollThrough(page);
    await v3Audit(page, "landing 390");
    expect(await coveredByBars(page)).toEqual([]);
  });
});

test.describe("landing at 320", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test("no horizontal scroll, and the nav fits", async ({ page }) => {
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const l of [page.locator("header.nav").getByRole("link", { name: CTA }), page.getByRole("button", { name: "Menu" })]) {
      const b = (await l.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(320);
    }
  });
});

// Fix round 1: a tablet layout between the phone (720) and the desktop. Below 1100 px the nav links fold into the menu,
// the catch stacks, how it works is two by two, the footer is two columns; below 900 the two-column sections stack.
for (const [w, h] of [
  [768, 1024],
  [1024, 768],
] as const) {
  test.describe(`landing at ${w}`, () => {
    test.use({ viewport: { width: w, height: h } });

    test("no sideways scroll; the nav is one row with its links in the menu; crops at least 300 px; the catch stacks; the footer is two columns", async ({ page }) => {
      await page.goto("/");
      await scrollThrough(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(w);

      const nav = page.locator("header.nav");
      expect((await nav.boundingBox())!.height).toBeLessThanOrEqual(80);
      const cta = nav.getByRole("link", { name: CTA });
      const menu = nav.getByRole("button", { name: "Menu" });
      await expect(menu).toBeVisible();
      await expect(nav.getByRole("navigation", { name: "Main" })).toBeHidden();
      // one row: the brand, the CTA and the menu share a line, and the CTA's label does not wrap
      const [brand, c, m] = await Promise.all([nav.getByRole("link", { name: "HourSeal home" }), cta, menu].map(async (l) => (await l.boundingBox())!));
      expect(c.height).toBeLessThanOrEqual(56);
      for (const b of [c, m]) expect(Math.abs(b.y + b.height / 2 - (brand.y + brand.height / 2))).toBeLessThanOrEqual(2);
      expect(m.x + m.width).toBeLessThanOrEqual(w);
      await menu.click();
      await expect(nav.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(4);
      await page.keyboard.press("Escape");

      for (const img of await page.locator(".flow-shot img").all()) expect((await img.boundingBox())!.width).toBeGreaterThanOrEqual(300);

      const catchSec = section(page, "catch");
      const list = (await catchSec.locator(".catch-list").boundingBox())!;
      const shot = (await catchSec.locator(".catch-shot").boundingBox())!;
      expect(shot.y).toBeGreaterThanOrEqual(list.y + list.height);

      const cols = await page.locator("footer .foot-top").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
      expect(cols).toBe(2);
      for (const col of await page.locator("footer .foot-top > div").all()) {
        const b = (await col.boundingBox())!;
        expect(b.x + b.width).toBeLessThanOrEqual(w);
      }
    });

    test(`v3 audit and nothing under a bar at ${w}`, async ({ page }) => {
      await page.goto("/");
      await scrollThrough(page);
      await v3Audit(page, `landing ${w}`);
      expect(await coveredByBars(page)).toEqual([]);
    });
  });
}

// Fix round 1 (controller ruling): the petrol footer is the landing's alone. The app pages keep the plain legal line,
// and nothing on them is petrol but the primary button and the logo.
test.describe("the petrol footer is landing-only", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  for (const path of ["/start", "/demo"]) {
    test(`${path} ends in the plain legal line, with no petrol band`, async ({ page }) => {
      await page.goto(path);
      const footer = page.locator("footer").last();
      await expect(footer).toContainText("HourSeal gives guidance, not legal advice. It files nothing for you.");
      expect(await bg(footer)).not.toBe(PETROL);
      const petrol = await page.evaluate((p) => {
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll("body *"))) {
          if (el.closest(".btn, button, svg")) continue;
          if (getComputedStyle(el).backgroundColor === p) out.push(`${el.tagName}.${el.className}`);
        }
        return out;
      }, PETROL);
      expect(petrol).toEqual([]);
    });
  }
});
