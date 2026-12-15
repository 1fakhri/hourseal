// The production pitch frames (e2e/final-screenshots.spec.ts): the base config with no web server and no global setup,
// so nothing starts locally and no shared test session is made. The spec's baseURL is production (FINAL_BASE moves it).
// Run: FINAL=1 npx playwright test -c pw.final.config.ts e2e/final-screenshots.spec.ts --workers=1
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  globalSetup: undefined,
  globalTeardown: undefined,
  webServer: undefined,
  projects: base.projects!.filter((p) => p.name === "chromium"),
});
