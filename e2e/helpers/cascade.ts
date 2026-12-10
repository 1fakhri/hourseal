// Test-only: a layered Tailwind utility meant to override an unlayered class from globals.css actually wins (U4 fix
// round 1 for .mono, U5 item 5 for .num). Tailwind 4 utilities sit in a cascade layer, so an unlayered rule beats any of
// them whatever the order or specificity: the class names can be right while the screen shows the other value. This
// reads what the browser computed, not the class list.
import { expect, type Locator } from "@playwright/test";

/** utility -> the computed property it sets and the value that shows it won */
const WINS: Record<string, { prop: "whiteSpace" | "overflowWrap"; value: string }> = {
  "whitespace-normal": { prop: "whiteSpace", value: "normal" },
  "[overflow-wrap:anywhere]": { prop: "overflowWrap", value: "anywhere" },
  "wrap-any": { prop: "overflowWrap", value: "anywhere" },
};

export type CascadeMiss = { text: string; cls: string; prop: string; got: string; want: string };

/**
 * Every element in `scope` that carries .num or .mono together with a wrap override that applies at this width
 * (unprefixed, or `max-[Npx]:` below N): the override's value is what the browser computed. Returns how many were
 * checked; fails with each element that still shows the unlayered class's value.
 */
export async function wrapOverridesWin(scope: Locator, what: string): Promise<number> {
  const res = await scope.evaluateAll(
    (els, wins) => {
      const misses: CascadeMiss[] = [];
      let checked = 0;
      const all = els.flatMap((e) => [e, ...e.querySelectorAll("*")]);
      for (const el of all) {
        const cls = [...el.classList];
        if (!cls.includes("num") && !cls.includes("mono")) continue;
        for (const c of cls) {
          const m = /^(?:max-\[(\d+)px\]:)?(.+?)!?$/.exec(c);
          const win = m && wins[m[2]];
          if (!win) continue;
          if (m[1] && !(window.innerWidth < Number(m[1]))) continue;
          checked++;
          const got = getComputedStyle(el)[win.prop];
          if (got !== win.value) misses.push({ text: (el.textContent ?? "").slice(0, 40), cls: c, prop: win.prop, got, want: win.value });
        }
      }
      return { checked, misses };
    },
    WINS,
  );
  expect(res.checked, `${what}: no .num/.mono element with a wrap override to check`).toBeGreaterThan(0);
  expect(res.misses, `${what}: the unlayered class still wins`).toEqual([]);
  return res.checked;
}
