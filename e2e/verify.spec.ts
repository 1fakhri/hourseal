import { expect, test, type Page } from "@playwright/test";
import { fixtureFiles, hasSealEnv, Sealer, sha256, utcText, type SealedPack } from "./helpers/seal";

test.skip(!hasSealEnv, "needs the dev Supabase env (.env.local)");
test.describe.configure({ mode: "serial" });

const f = fixtureFiles();
const file = (name: string, buffer: Buffer) => ({ name, mimeType: "text/plain", buffer });
// The drop zone is disabled until the page is hydrated: wait for it, then drop.
const upload = async (page: Page, ...files: Array<ReturnType<typeof file>>) => {
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel("Choose files to check").setInputFiles(files);
};

let sealer: Sealer;
let v1: SealedPack;
let v2: SealedPack;
let v3: SealedPack;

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
  v3 = await sealer.seal([{ kind: "receipt", mime: "text/plain", bytes: f.receipt }], 3, v2.packId);
  await sealer.tamperTsr(v3.slug);
});
test.afterAll(async () => {
  await sealer?.cleanup();
});

test('original files show "Unchanged since sealing"', async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("my-receipt.txt", f.receipt), file("whatsapp.txt", f.chat));
  await expect(page.getByText("Unchanged since sealing")).toHaveCount(2, { timeout: 20_000 });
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
  await expect(page.getByTestId("proves-heading")).toHaveClass(/text-ok/);
  await expect(page.getByText("The signature was checked in your browser")).toBeVisible();
  await expect(page.getByTestId("tsa-time")).toHaveText(utcText(v1.tsaTime));
  await expect(page.getByTestId("tsa-name")).toHaveText(/^(FreeTSA|DigiCert) — an independent timestamp authority$/);
  await expect(page.getByTestId("tsa-cn")).toHaveText(v1.tsa);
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

test("a record whose timestamp does not verify shows no green rows and no unverified values", async ({ page }) => {
  await page.goto(`/verify/${v3.slug}`);
  await expect(page.getByText("Timestamp not confirmed")).toBeVisible({ timeout: 20_000 });
  await upload(page, file("receipt.txt", f.receipt));
  await expect(page.getByText("but the seal itself is not confirmed")).toBeVisible();
  await expect(page.getByText("Unchanged since sealing")).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "seal on this record" })).toBeVisible();
  await expect(page.getByText("Not confirmed — the timestamp could not be verified")).toBeVisible();
  await expect(page.getByText(utcText(v3.tsaTime))).toHaveCount(0);
  await expect(page.getByTestId("tsa-name")).toHaveCount(0);
  await expect(page.getByTestId("proves-heading")).not.toHaveClass(/text-ok/);
  await expect(page.getByTestId("proves-heading").locator("svg")).toHaveCount(1);
  await expect(page.getByText("it did not verify")).toBeVisible();
  await expect(page.getByText("The signature was checked in your browser")).toHaveCount(0);
});

test("a file that cannot be hashed is not reported as different", async ({ page }) => {
  await page.addInitScript(() => {
    const d = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = ((alg: AlgorithmIdentifier, data: BufferSource) =>
      data.byteLength === 7 ? Promise.reject(new Error("boom")) : d(alg, data)) as typeof crypto.subtle.digest;
  });
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("seven.txt", Buffer.from("1234567")));
  await expect(page.getByText("Couldn't read this file — try again")).toBeVisible();
  await expect(page.getByText("Different from the sealed file")).toHaveCount(0);
});

test("the drop zone is inert in the server HTML and stray drops never navigate away", async ({ page, request, baseURL }) => {
  const html = await (await request.get(`${baseURL}/verify/${v1.slug}`)).text();
  expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*Loading/);
  await page.goto(`/verify/${v1.slug}`);
  await expect(page.getByRole("button", { name: "Choose files", exact: true })).toBeEnabled({ timeout: 20_000 });
  const prevented = await page.evaluate(() => {
    const out: boolean[] = [];
    for (const type of ["dragover", "drop"]) {
      const ev = new DragEvent(type, { bubbles: true, cancelable: true });
      document.querySelector("h1")!.dispatchEvent(ev);
      out.push(ev.defaultPrevented);
    }
    return out;
  });
  expect(prevented).toEqual([true, true]);
});

test("a red row shakes once; reduced motion switches the shake off", async ({ page }) => {
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("edited.txt", f.edited));
  const red = page.locator("li.gh-shake");
  await expect(red).toHaveCount(1);
  const anim = await red.evaluate((el) => {
    const c = getComputedStyle(el);
    return { name: c.animationName, count: c.animationIterationCount };
  });
  expect(anim.name).toContain("gh-shake");
  expect(anim.count).toBe("1, 1");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/verify/${v1.slug}`);
  await upload(page, file("edited.txt", f.edited));
  await expect(page.locator("li.gh-shake")).toHaveCount(1);
  expect(await page.locator("li.gh-shake").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});
