import { en } from "./en";

/** The active messages. English only for now; the keys are ready for hi/id. */
export const t = en;

/** Fills `{name}` placeholders. Unknown placeholders are left as they are so a missing value is visible. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
