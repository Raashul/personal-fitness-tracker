import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // PGlite loads its WASM via new URL(..., import.meta.url); bundling breaks that, so load it from node_modules.
  serverExternalPackages: ["@electric-sql/pglite"],
  async redirects() {
    return [{ source: "/", destination: "/chat", permanent: false }];
  },
  // Migrations are read from ./drizzle at startup; ship them with every serverless function.
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  partialPrefetching: true,
  experimental: {
    // Revisiting a tab within 5 minutes renders from the client cache. Writes call router.refresh(), which clears it.
    staleTimes: { dynamic: 300 },
  },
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
