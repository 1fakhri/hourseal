import type { NextConfig } from "next";

// Harness pages named page.dev.tsx (e.g. src/app/dev/ocr) are routed only outside production
// builds, so their code is never compiled into or served by a production build.
const nextConfig: NextConfig = {
  pageExtensions: ["tsx", "ts", "jsx", "js", ...(process.env.NODE_ENV === "production" ? [] : ["dev.tsx"])],
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
