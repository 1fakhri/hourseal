import { defineConfig } from "vitest/config";
import path from "node:path";

const alias = { "@": path.resolve(import.meta.dirname, "src") };
const setupFiles = ["./vitest.setup.ts"];

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "node", environment: "node", setupFiles, include: ["src/**/*.test.ts"] },
      },
      {
        resolve: { alias },
        test: { name: "dom", environment: "jsdom", setupFiles, include: ["src/**/*.test.tsx"] },
      },
    ],
  },
});
