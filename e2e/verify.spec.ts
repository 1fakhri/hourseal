import { expect, test, type Page } from "@playwright/test";
import { fixtureFiles, hasSealEnv, Sealer, sha256, utcText, type SealedPack } from "./helpers/seal";

test.skip(!hasSealEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });

const f = fixtureFiles();
const file = (name: string, buffer: Buffer) => ({ name, mimeType: "text/plain", buffer });
// The page is hydrated once the client-side timestamp check has finished; dropping earlier would be lost.
const upload = async (page: Page, ...files: Array<ReturnType<typeof file>>) => {
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
};

let sealer: Sealer;
let v1: SealedPack;
let v2: SealedPack;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(120_000);
  sealer = new Sealer();
  await sealer.start(baseURL!);
  v1 = await sealer.seal(
    [
      { kind: "receipt", mime: "text/plain", bytes: f.receipt },
      { kind: "chat_export", mime: "text/plain", bytes: f.chat },
    ],
    1,
    null,
  );
  v2 = await sealer.seal(
    [
      { kind: "receipt", mime: "text/plain", bytes: f.receipt },
      { kind: "screenshot", mime: "text/plain", bytes: f.later },
    ],
    2,
    v1.packId,
  );
});
test.afterAll(async () => {
  await sealer?.cleanup();
});

test('original files show "Unchanged since sealing"', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("my-receipt.txt", f.receipt), file("whatsapp.txt", f.chat));
  await expect(page.getByText("Unchanged since sealing")).toHaveCount(2);
  await expect(page.getByText("Different from the sealed file")).toHaveCount(0);
  await expect(page.getByText("receipt-1.txt").first()).toBeVisible();
  await expect(page.getByText("Every sealed file has been checked")).toBeVisible();
});

test('an edited copy shows "Different from the sealed file" with both hashes on expand', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("edited-receipt.txt", f.edited));
  await expect(page.getByText("Different from the sealed file")).toBeVisible();
  await expect(page.getByText(sha256(f.edited))).toHaveCount(0);
  await page.getByRole("button", { name: /show fingerprints/i }).click();
  await expect(page.getByText(sha256(f.edited))).toBeVisible();
  await expect(page.getByText(sha256(f.receipt))).toBeVisible();
  await expect(page.getByText("Not checked yet").first()).toBeVisible();
});

test('shows the TSA time and name and the "What this proves / what it doesn\'t" box', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await expect(page.getByRole("heading", { name: "Check sealed evidence" })).toBeVisible();
  await expect(page.getByText("Timestamp confirmed")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("tsa-time")).toHaveText(utcText(v1.tsaTime));
  await expect(page.getByTestId("tsa-name")).toHaveText(v1.tsa);
  await expect(page.getByRole("heading", { name: "What this proves, and what it doesn't" })).toBeVisible();
  await expect(page.getByText("byte for byte")).toBeVisible();
  await expect(page.getByText(/who wrote it/)).toBeVisible();
  await expect(page.getByText("Your files stay on this device")).toBeVisible();
  await expect(page.getByText("Version 1", { exact: true })).toBeVisible();
});

test("old file verifies against its version", async ({ page }) => {
  // the chat export exists only in v1: green on v1, red on v2
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("chat.txt", f.chat));
  await expect(page.getByText("Unchanged since sealing")).toBeVisible();
  await page.goto(`/verify/${v2.slug}`);
  await expect(page.getByText("This replaces an earlier sealed version")).toBeVisible();
  await upload(page, file("chat.txt", f.chat));
  await expect(page.getByText("Different from the sealed file")).toBeVisible();
});

test("unknown slug shows a not-found state", async ({ page }) => {
  await page.goto("/verify/aaaaaaaaaaaaaaaaaaaaaa");
  await expect(page.getByRole("heading", { name: "We can't find that sealed pack" })).toBeVisible();
  await page.goto("/verify/x");
  await expect(page.getByRole("heading", { name: "We can't find that sealed pack" })).toBeVisible();
});
