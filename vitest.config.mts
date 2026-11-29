import { defineConfig } from "vitest/config";
import path from "node:path";

// `server-only` throws outside the react-server condition; unit tests import server modules directly
const alias = {
  "@": path.resolve(import.meta.dirname, "src"),
  "server-only": path.resolve(import.meta.dirname, "vitest.server-only.ts"),
};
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
