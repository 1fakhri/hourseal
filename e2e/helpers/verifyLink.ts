// Test-only: the sealed screen's verify link is shown whole (U4 item 10, fix round 1). Text content is not enough (the
// review found it clipped while toHaveText passed): at each width the link's own box shows all of it (nothing scrolled
// or clipped away), sits inside its card, and never runs under its Copy button.
import { expect, type Page } from "@playwright/test";

export type LinkFit = { width: number; scroll: number; client: number; inCard: boolean; overlapsCopy: boolean; lines: number };

export async function verifyLinkFits(page: Page, widths = [390, 1440]): Promise<Record<number, LinkFit>> {
  const out: Record<number, LinkFit> = {};
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: w > 500 ? 900 : 844 });
    await page.getByTestId("pack-verify-link").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const fit = await page.getByTestId("pack-verify-link").evaluate((el) => {
      const r = el.getBoundingClientRect();
      // the card: the link's nearest bordered box
      let card = el.parentElement!;
      while (card.parentElement && getComputedStyle(card).borderTopWidth === "0px") card = card.parentElement;
      const c = card.getBoundingClientRect();
      const copy = [...card.querySelectorAll("button")].find((b) => /Copy verify link/.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));
      const b = copy?.getBoundingClientRect();
      const overlap = !!b && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
      return {
        scroll: el.scrollWidth,
        client: el.clientWidth,
        inCard: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5,
        overlapsCopy: overlap,
        lines: Math.round(r.height / lineHeight),
        right: r.right,
        vw: document.documentElement.clientWidth,
      };
    });
    out[w] = { width: w, scroll: fit.scroll, client: fit.client, inCard: fit.inCard, overlapsCopy: fit.overlapsCopy, lines: fit.lines };
    expect(fit.scroll, `verify link at ${w}: scrollWidth ${fit.scroll} > clientWidth ${fit.client} (clipped)`).toBeLessThanOrEqual(fit.client);
    expect(fit.inCard, `verify link at ${w}: outside its card`).toBe(true);
    expect(fit.overlapsCopy, `verify link at ${w}: under the Copy button`).toBe(false);
    expect(fit.right, `verify link at ${w}: past the screen's edge`).toBeLessThanOrEqual(fit.vw);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return out;
}
