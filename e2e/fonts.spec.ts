// V3 Task 1: the one face is Mona Sans (with its wdth axis), and it draws the rupee sign itself: a loaded Mona Sans face
// covers U+20B9, and "₹₹₹₹" is as wide over a serif fallback as over a monospace one (no fallback glyph).
import { expect, test } from "@playwright/test";

for (const [w, h] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`Mona Sans draws ₹ at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/start");
    await page.evaluate(() => document.fonts.ready);
    // the latin-ext file loads when a character in its range is used: ask for ₹ the way a rendered amount would
    await page.evaluate(() => document.fonts.load('16px "Mona Sans"', "₹"));
    expect(
      await page.evaluate(() => [...document.fonts].some((f) => /Mona Sans/.test(f.family) && f.status === "loaded" && /U\+20(A|B)/i.test(f.unicodeRange))),
    ).toBe(true);
    const [serif, mono] = await page.evaluate(() => {
      const ctx = document.createElement("canvas").getContext("2d")!;
      const width = (font: string) => {
        ctx.font = font;
        return ctx.measureText("₹₹₹₹").width;
      };
      return [width('16px "Mona Sans", serif'), width('16px "Mona Sans", monospace')];
    });
    expect(serif).toBeGreaterThan(0);
    expect(serif).toBeCloseTo(mono, 2);
    // the body is set in it
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/Mona Sans/);
  });
}
