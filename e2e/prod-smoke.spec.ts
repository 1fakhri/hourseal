import { expect, test } from "@playwright/test";

test("dev harness pages are not served by the production build", async ({ request }) => {
  const res = await request.get("/dev/ocr");
  expect(res.status()).toBe(404);
});
