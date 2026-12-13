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
