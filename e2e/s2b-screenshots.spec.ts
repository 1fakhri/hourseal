// S2b (security gate 2, H-1, closed by structure): the two new questions, at 1440 and 390, light and dark, swept for
// contrast and 48 px targets. Only runs with SHOTS=1:
// `SHOTS=1 npx playwright test e2e/s2b-screenshots.spec.ts --project=chromium --workers=1`.
// 1. "Who are you in this chat?" while nobody is chosen: Extract waits for it.
// 2. "How much did you send here?": the victim's "I have transferred to [UPI]" states no amount, and the scammer's
//    request named ₹500 first (re-review 3, A-en); the choices are largest first (re-check X2). No AI quota:
//    /api/extract is answered with a fixed extraction built here from the real tokenized request through the real
//    runExtraction (an honest stand-in model that reads ₹2,40,000).
// 3. The Indonesia demo with both receipts: "Sudah saya transfer." states no amount, so it is asked even though its
//    receipt pairs with it (re-check X1), the receipt's amount first and no "Not my payment"; one tap settles it.
// Writes only pitch/screenshots/dev/s2b-* files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { runExtraction } from "../src/lib/ai/extract";
import { rulesExtract } from "../src/lib/ai/rules";
import type { ExtractionInput } from "../src/lib/ai/schema";
import { contrastFailures, smallTargets, textUnderActions } from "./helpers/contrast";
import { hasSupabaseEnv, ownSession } from "./helpers/cases";
import { cleanupCoreCases, demoFilesReady, extract, startDemo, startFromLanding } from "./helpers/coreLoop";

test.skip(!hasSupabaseEnv || !process.env.SHOTS, "set SHOTS=1 (needs .env.local)");
test.describe.configure({ mode: "serial" });
ownSession();

const OUT = resolve(__dirname, "../../pitch/screenshots/dev");
const SWEEP = resolve(OUT, "s2b-sweep.json");
const sweep: Record<string, { contrast: string[]; targets: string[]; under?: string[] }> = existsSync(SWEEP) ? JSON.parse(readFileSync(SWEEP, "utf8")) : {};
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata" });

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
      await page.screenshot({ path: `${OUT}/s2b-${tag}.png`, fullPage: true });
      sweep[tag] = { contrast: await contrastFailures(page), targets: await smallTargets(page), under: await textUnderActions(page) };
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  writeFileSync(SWEEP, JSON.stringify(sweep, null, 2));
}

const BASE = readFileSync(resolve(__dirname, "../src/lib/chat/__fixtures__/android-in.txt"), "utf8");
// the demo chat's second UPI ID, read from the fixture (UI gate 2, m19)
const DEMO_UPI = /Rs 2,40,000 to (\S+@\w+)\./.exec(BASE)![1];
const CHAT = BASE.replace(`Transfer another Rs 2,40,000 to ${DEMO_UPI}.`, `Pay Rs 500 fee and Rs 2,40,000 to ${DEMO_UPI}.`)
  .trimEnd()
  .concat(`\n20/11/2026, 22:30 - Meera Iyer: I have transferred to ${DEMO_UPI}.\n`);

/** The fixed extraction, through the real pipeline: an honest model that reads ₹50,000 and ₹2,40,000 (India), or
 *  (`rulesAsModel`) one that reports exactly the payments the rules read. */
async function fixedExtraction(page: Page, rulesAsModel = false) {
  await page.route("**/api/extract", async (route) => {
    const body = route.request().postDataJSON() as ExtractionInput & { caseId: string };
    const input: ExtractionInput = { country: body.country, chat: body.chat, receipt: body.receipt, ...(body.victimSender ? { victimSender: body.victimSender } : {}) };
    const rules = rulesExtract(input);
    const id = (s: string) => body.chat.split("\n").find((l) => l.includes(s))!.split(" | ")[0];
    const reply = JSON.stringify({
      scamType: rules.scamType,
      tactic: "Posed as police and demanded transfers under threat of arrest.",
      timeline: rules.timeline.slice(0, 15),
      payments: rulesAsModel
        ? rules.payments.filter((p) => p.sourceIds.some((i) => /^m\d+$/.test(i))).map((p) => ({ amount: p.amount, currency: p.currency, sourceIds: p.sourceIds.filter((i) => /^m\d+$/.test(i)) }))
        : [
            { amount: "50000", currency: "INR", sourceIds: [id("₹50,000 just")] },
            { amount: "240000", currency: "INR", sourceIds: [id("I have transferred to")] },
          ],
      suspects: rules.suspects.map((s) => ({ token: s.token, sourceIds: s.sourceIds })),
      narrative: rulesAsModel ? "I was contacted on WhatsApp by someone who said he was from my bank." : "I was contacted on WhatsApp by someone who said he was from the Mumbai Cyber Cell.",
    });
    const { result } = await runExtraction(input, [{ name: "gemini", model: "fixed-e2e", generate: async () => reply }], { log: () => {} });
    await route.fulfill({ json: { ...result, droppedFields: [] } });
  });
}

test("the victim is chosen before extraction, and an amount the chat doesn't state is asked", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startFromLanding(page, "India");
  await page.getByRole("link", { name: "Add your evidence" }).click();
  await expect(page).toHaveURL(new RegExp(`/case/${id}/evidence$`));
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose your chat export and screenshots").setInputFiles({ name: "WhatsApp Chat with Mumbai Cyber Cell.txt", mimeType: "text/plain", buffer: Buffer.from(CHAT) });
  await expect(page.getByRole("list", { name: "Your files" }).getByRole("listitem")).toHaveCount(1);

  // 1. nobody chosen: no "I'd rather not say", the required line, and Extract waits with the reason
  const picker = page.locator('fieldset[data-victim-picker="required"]');
  await expect(picker).toBeVisible();
  await expect(page.getByText("I'd rather not say")).toHaveCount(0);
  await expect(picker.getByText("Choose one to go on. We read the payments from this person's messages.")).toBeVisible();
  const go = page.getByRole("button", { name: "Extract the details" });
  await expect(go).toBeDisabled();
  await expect(page.locator("#extract-why")).toHaveText("Choose who you are in the chat first.");
  await shot(page, "who-required");

  await page.getByRole("radio", { name: "Meera Iyer" }).check();
  await expect(page.locator('fieldset[data-victim-picker="chosen"]')).toBeVisible();
  await expect(go).toBeEnabled();

  // 2. the amount question
  await fixedExtraction(page);
  expect(await extract(page, id)).toBe("gemini");
  await page.unroute("**/api/extract");
  const numbers = page.locator('section[data-beat="numbers"]');
  await expect(numbers).toHaveAttribute("data-state", "open");
  const ask = numbers.getByRole("group", { name: "How much did you send here?" });
  await expect(ask).toHaveCount(1);
  await expect(ask.getByRole("button")).toHaveText(["₹2,40,000", "₹500", "Enter the amount", "Not my payment"]);
  await expect(numbers.getByText("How much did you send here? Your message doesn't say, so we can't be sure.")).toBeVisible();
  // the AI's ₹2,40,000 for the same message is its own asked row
  await expect(numbers.getByText("Only the AI found this payment. Is it one of yours?")).toBeVisible();
  await expect(page.locator("#gate-why")).toHaveText("Choose how much you sent for each payment we asked about.");
  await shot(page, "amount");

  // "Enter the amount" opens the field; a chosen amount is pressed and shown
  await ask.getByRole("button", { name: "Enter the amount" }).click();
  await expect(numbers.getByLabel("Enter the amount")).toBeFocused();
  await shot(page, "amount-enter");
  await ask.getByRole("button", { name: "₹2,40,000" }).click();
  await expect(ask.getByRole("button", { name: "₹2,40,000" })).toHaveAttribute("aria-pressed", "true");
  await expect(numbers.getByLabel("Enter the amount")).toHaveCount(0);
  await expect(page.locator("#gate-why")).toHaveText("Say whether each payment we asked about is yours.");
  await shot(page, "amount-chosen");
});

test("the Indonesia demo: the receipt-backed amountless transfer is asked once, the receipt's amount first", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await startDemo(page, "Indonesia");
  await demoFilesReady(page, 3);
  await expect(page.getByRole("radio", { name: "Dewi Lestari" })).toBeChecked();
  await fixedExtraction(page, true);
  expect(await extract(page, id)).toBe("gemini");
  await page.unroute("**/api/extract");
  const numbers = page.locator('section[data-beat="numbers"]');
  await expect(numbers).toHaveAttribute("data-state", "open");
  const ask = numbers.getByRole("group", { name: "How much did you send here?" });
  await expect(ask).toHaveCount(1);
  await expect(ask.getByRole("button")).toHaveText(["Rp 2.500.000", "Rp 12.500.000", "Enter the amount"]);
  await expect(numbers.getByText("How much did you send here? Your message doesn't say. The first choice is the amount on your receipt.")).toBeVisible();
  await expect(page.locator("#gate-why")).toHaveText("Choose how much you sent for each payment we asked about.");
  await shot(page, "id-amount");
  await ask.getByRole("button", { name: "Rp 2.500.000" }).click();
  await expect(ask.getByRole("button", { name: "Rp 2.500.000" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('section[data-beat="mismatch"]')).toHaveCount(0);
  await expect(page.locator("#gate-why")).not.toHaveText("Choose how much you sent for each payment we asked about.");
  await shot(page, "id-amount-chosen");
});
