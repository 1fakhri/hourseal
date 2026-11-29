import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      // Invisible characters must be written as \u escapes so reviewers can see them.
      "no-irregular-whitespace": [
        "error",
        { skipStrings: false, skipRegExps: false, skipTemplates: false, skipComments: false, skipJSXText: false },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // vendored OCR engine, copied from node_modules by scripts/copy-tessdata.mjs (gitignored)
    "public/tesseract/**",
    "public/tessdata/**",
  ]),
]);

export default eslintConfig;
