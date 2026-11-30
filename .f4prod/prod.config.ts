import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: /prod\.spec\.ts$/,
  outputDir: "./out",
  reporter: "list",
  workers: 1,
  projects: [{ name: "prod", use: { ...devices["Desktop Chrome"], baseURL: "https://goldenhour-help.vercel.app" } }],
});
