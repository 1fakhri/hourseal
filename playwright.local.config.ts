// The v3 acceptance runs (plan-v3 "Acceptance procedure"): the base config against a server already running (one next
// server at a time on this machine), chromium only, no web server started here. V3_BASE_URL points it at another port
// when :3000 is taken (default http://localhost:3000).
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const baseURL = process.env.V3_BASE_URL;
export default defineConfig({
  ...base,
  webServer: undefined,
  projects: base.projects!.filter((p) => p.name === "chromium").map((p) => (baseURL ? { ...p, use: { ...p.use, baseURL } } : p)),
});
