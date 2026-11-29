import { defineConfig, devices } from "@playwright/test";

// Default project runs against the production build. Specs that need /dev/* harness pages (which
// exist only outside production) live in the "chromium-dev" project, served by a separate dev
// server on :3001. CI never reuses a running server.
const reuse = !process.env.CI;
export default defineConfig({
  testDir: "./e2e",
  // one shared anonymous Supabase session per run (sign-ups are rate limited per IP)
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { trace: "on-first-retry" },
  projects: [
    {
      name: "chromium",
      testIgnore: /\.dev\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3000" },
    },
    {
      name: "chromium-dev",
      testMatch: /\.dev\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3001" },
    },
  ],
  webServer: [
    {
      command: "npm run build && npm run start",
      url: "http://localhost:3000",
      reuseExistingServer: reuse,
      timeout: 240_000,
    },
    {
      command: "npx next dev -p 3001",
      url: "http://localhost:3001",
      reuseExistingServer: reuse,
      timeout: 120_000,
    },
  ],
});
