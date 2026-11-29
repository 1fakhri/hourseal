import type { NextConfig } from "next";

// Harness pages named page.dev.tsx (e.g. src/app/dev/ocr) are routed only outside production
// builds, so their code is never compiled into or served by a production build.
const nextConfig: NextConfig = {
  pageExtensions: ["tsx", "ts", "jsx", "js", ...(process.env.NODE_ENV === "production" ? [] : ["dev.tsx"])],
  // pgSsl() reads the pinned Supabase CA from disk at runtime: trace it into the API functions.
  outputFileTracingIncludes: {
    "/api/*": ["./supabase/prod-ca-2021.crt"],
  },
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
