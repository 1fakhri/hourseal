// Task P1: "Download the sealed files" on a sealed demo case. The zip's files check green on the verify page; the
// receipt with one byte changed checks red. The pack PDF's page-1 verify link is the pack's own verify page.
// Runs the real extraction and seal (rate limited per session): --workers=1.
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { hasSupabaseEnv, localCase, ownSession } from "./helpers/cases";
import { cleanupCoreCases, confirmAll, demoFilesReady, extract, seal, startDemo } from "./helpers/coreLoop";
import { verifyLinkFits } from "./helpers/verifyLink";

test.skip(!hasSupabaseEnv, "needs the dev Supabase env (.env.local)");
ownSession();
test.afterAll(cleanupCoreCases);
test.use({ timezoneId: "Asia/Kolkata", acceptDownloads: true });

async function download(page: Page, name: string | RegExp) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
  return { name: dl.suggestedFilename(), bytes: readFileSync((await dl.path())!) };
}

async function pageOneText(bytes: Buffer): Promise<string> {
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const tc = await (await doc.getPage(1)).getTextContent();
  return tc.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/\s+/g, " ");
}

test("download the sealed files: green on verify as they are, red with one byte of the receipt changed; the PDF links to this pack", async ({ page }) => {
  test.setTimeout(300_000);
  const id = await startDemo(page, "India");
  await demoFilesReady(page, 2);
  await extract(page, id);
  await confirmAll(page, id);
  const pack = await seal(page, id);
  const local = (await localCase(page, id))!;
  expect(local.isDemo).toBe(true);
  // the whole verify link shows at 390 and 1440: never clipped, inside its card, never under Copy (U4 fix round 1)
  await expect(page.getByTestId("pack-verify-link")).toHaveText(`https://hourseal.vercel.app/verify/${pack.public_slug}`);
  await verifyLinkFits(page);

  // the zip: hourseal-sealed-files-v1.zip, the two sealed files under the neutral names the pack page lists in "Files
  // sealed" (chat-export-1.zip / receipt-1.png, the manifest's labels; U10 item 3), nothing else
  const stored = (await page.getByTestId("pack-files").locator("li > span:first-child").allTextContents()).sort();
  expect(stored).toEqual(["chat-export-1.zip", "receipt-1.png"]);
  const zipFile = await download(page, "Download the sealed files");
  expect(zipFile.name).toBe(`hourseal-sealed-files-v${pack.version}.zip`);
  const zip = await JSZip.loadAsync(zipFile.bytes);
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  expect(entries.map((f) => f.name).sort()).toEqual(stored);
  const files = await Promise.all(
    entries.map(async (f) => ({ name: f.name, mimeType: f.name.endsWith(".png") ? "image/png" : "application/zip", buffer: Buffer.from(await f.async("uint8array")) })),
  );

  // the PDF's page 1 points at this pack's verify page (production origin, or this server's when run locally)
  const pdf = await download(page, "Download the PDF");
  const link = /https?:\/\/\S+?\/verify\/[A-Za-z0-9_-]+/.exec(await pageOneText(pdf.bytes))?.[0];
  const origin = new URL(page.url()).origin;
  expect([`https://hourseal.vercel.app/verify/${pack.public_slug}`, `${origin}/verify/${pack.public_slug}`]).toContain(link);

  // the originals: green
  await page.goto(`/verify/${pack.public_slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
  const verdict = page.getByTestId("verdict");
  await expect(verdict).toHaveAttribute("data-verdict", "unchanged", { timeout: 20_000 });
  await expect(verdict.getByRole("heading")).toHaveText("Every sealed file matches.");
  await expect(verdict).toContainText("2 checked. 2 unchanged since sealing.");

  // one byte of the receipt changed: red
  const receipt = files.find((f) => f.name === "receipt-1.png")!;
  const edited = Buffer.from(receipt.buffer);
  const at = Math.floor(edited.length / 2);
  edited[at] = edited[at] ^ 0xff;
  await page.getByLabel("Choose files to check").setInputFiles({ name: "receipt-edited.png", mimeType: "image/png", buffer: edited });
  await expect(verdict).toHaveAttribute("data-verdict", "different", { timeout: 20_000 });
  await expect(verdict.getByRole("heading")).toContainText("1 file is different");
  await expect(verdict).toContainText("receipt-edited.png is not the file that was sealed");
});
