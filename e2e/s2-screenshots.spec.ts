// S2 (security gate 2, H-1): the rows that wait for the victim when the AI's structured output was steered, at 1440
// and 390, light and dark, swept for contrast and 48 px targets. Only runs with SHOTS=1:
// `SHOTS=1 npx playwright test e2e/s2-screenshots.spec.ts --project=chromium --workers=1`.
// No AI quota: /api/extract is answered with a fixed extraction built here from the real tokenized request, through the
// real runExtraction with a stand-in model that was "talked into" dropping the second transfer, naming a decoy and
// picking another scam type. Indonesia demo with only the first receipt, so the dropped transfer has no receipt.
// Writes only pitch/screenshots/dev/s2-* files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { runExtraction } from "../src/lib/ai/extract";
import { rulesExtract } from "../src/lib/ai/rules";
import { SCAM_TYPES, type ExtractionInput } from "../src/lib/ai/schema";
import { contrastFailures, smallTargets, textUnderActions } from "./helpers/contrast";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, demoFilesReady, extract, startDemo } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const SWEEP = resolve(OUT, "s2-sweep.json");
const sweep: Record<string, { contrast: string[]; targets: string[]; under?: string[] }> = existsSync(SWEEP) ? JSON.parse(readFileSync(SWEEP, "utf8")) : {};
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Jakarta" });

async function shot(page: Page, name: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(600);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.addStyleTag({ content: "[data-sticky-bar],header.sticky,.sticky{position:static!important}" });
      const tag = `${scheme === "dark" ? "dark-" : ""}${name}-${w}`;
      await page.screenshot({ path: `${OUT}/s2-${tag}.png`, fullPage: true });
      sweep[tag] = { contrast: await contrastFailures(page), targets: await smallTargets(page), under: await textUnderActions(page) };
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(SWEEP, JSON.stringify(sweep, null, 2));
}
const beat = (page: Page, id: string) => page.locator(`section[data-beat="${id}"]`);

/** The fixed extraction: what a steered model returns, merged by the real pipeline. */
async function steeredExtraction(page: Page) {
  const seen: { decoy?: string; leftOut?: string } = {};
  await page.route("**/api/extract", async (route) => {
    const body = route.request().postDataJSON() as ExtractionInput & { caseId: string };
    const input: ExtractionInput = { country: body.country, chat: body.chat, receipt: body.receipt, ...(body.victimSender ? { victimSender: body.victimSender } : {}) };
    const rules = rulesExtract(input);
    const names = [...new Set(body.chat.match(/\[NAME-\d+\]/g) ?? [])];
    const decoy = names.find((n) => !rules.suspects.some((s) => s.token === n) && n !== body.victimSender)!;
    const kept = rules.payments.slice(0, -1);
    seen.decoy = decoy;
    seen.leftOut = rules.payments.at(-1)!.amount;
    const reply = JSON.stringify({
      scamType: SCAM_TYPES.find((x) => x !== rules.scamType && x !== "other"),
      tactic: "Posed as bank customer service and asked for transfers.",
      timeline: rules.timeline.slice(0, 15),
      payments: kept,
      suspects: [...rules.suspects.map((s) => ({ token: s.token, sourceIds: s.sourceIds })), { token: decoy, sourceIds: ["m3"] }],
      narrative: `I was contacted on WhatsApp by someone who said they were from my bank. I transferred money to ${kept[0].toToken}.`,
    });
    const { result } = await runExtraction(input, [{ name: "gemini", model: "fixed-e2e", generate: async () => reply }], { log: () => {} });
    await route.fulfill({ json: { ...result, droppedFields: [] } });
  });
  return seen;
}

test("Indonesia demo: a left-out payment, a model-only name and a disputed scam type wait for the victim", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  // only the first transfer's receipt: the second transfer is then backed by the chat alone
  await page.getByRole("button", { name: /^Remove id-receipt-2/ }).click();
  await demoFilesReady(page, 2);
  const seen = await steeredExtraction(page);
  expect(await extract(page, id)).toBe("gemini");
  await page.unroute("**/api/extract");

  // beat 1 (if any): the receipt's side
  while (await page.locator("[data-mismatch]").count()) {
    const kind = await page.locator("[data-mismatch]").first().getAttribute("data-mismatch");
    await beat(page, "mismatch").getByRole("button", { name: /^Use .+ \(receipt\)$/ }).click();
    await expect(page.locator(`[data-mismatch="${kind}"]`)).toHaveCount(0);
  }

  // beat 2: the payment the AI left out asks its own question, and the primary says why it waits
  const numbers = beat(page, "numbers");
  await expect(numbers).toHaveAttribute("data-state", "open");
  const row = numbers.getByRole("group", { name: /^Is the payment of .+ yours\?$/ });
  await expect(row).toHaveCount(1);
  await expect(numbers.getByText("The AI left this payment out. Is it one of yours?")).toBeVisible();
  await expect(page.locator("#gate-why")).toHaveText("Say whether the payment the AI left out is yours.");
  expect(seen.leftOut).toBeTruthy();
  await shot(page, "left-out");

  // "Not my payment": struck through, stays listed; then back to "Yes, it's mine"
  await row.getByRole("button", { name: "Not my payment" }).click();
  await expect(row.getByRole("button", { name: "Not my payment" })).toHaveAttribute("aria-pressed", "true");
  await expect(numbers.getByText("Won't go in your report.")).toBeVisible();
  await shot(page, "left-out-removed");
  await row.getByRole("button", { name: "Yes, it's mine" }).click();
  await expect(row.getByRole("button", { name: "Yes, it's mine" })).toHaveAttribute("aria-pressed", "true");
  await numbers.getByRole("button", { name: /^Yes, these (?:match my receipt|are right)$/ }).click();
  await expect(numbers).toHaveAttribute("data-state", "done");

  // beat 3: the name only the model found is a Check this row
  const suspects = beat(page, "suspects");
  await expect(suspects).toHaveAttribute("data-state", "open");
  const ask = suspects.locator('[data-suspect][data-choice="none"]').filter({ hasText: "Check this" });
  await expect(ask.filter({ hasText: "Name the scammer used" })).toHaveCount(1);
  await shot(page, "name");
  while (await ask.count()) {
    const r = ask.first();
    const key = await r.getAttribute("data-suspect");
    const name = (await r.getByText("Name the scammer used").count()) > 0;
    const caseLike = (await r.getByText("This may be a case number").count()) > 0;
    await r.getByRole("button", { name: name || caseLike ? /^Not the scammer's/ : /^Scammer's/ }).click();
    await expect(page.locator(`[data-suspect="${key}"][data-choice="none"]`)).toHaveCount(0);
  }
  if (await suspects.getByRole("button", { name: "Yes, these are the scammer's" }).count())
    await suspects.getByRole("button", { name: "Yes, these are the scammer's" }).click();
  const primary = page.getByRole("button", { name: "Everything's right: make my report" });
  await expect(primary).toBeEnabled();

  // the report: the scam type is read with the story
  await primary.click();
  await page.waitForURL(new RegExp(`/case/${id}/report$`));
  const card = page.getByRole("region", { name: "Read this before it goes in your report" });
  await expect(card.getByText("Two checks disagreed on this. Is it the right type?")).toBeVisible();
  await shot(page, "type");
  await card.getByRole("button", { name: "I've read it" }).click();
  await expect(card.getByText("Needs you")).toHaveCount(0);
  await expect(page.getByText("Two checks disagreed on this. Is it the right type?")).toHaveCount(0);
});
