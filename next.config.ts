import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // `pg` uses optional native bindings; keep it out of the server bundle.
  serverExternalPackages: ["pg"],
  // The browser that makes the posters' print files (src/lib/print-file.ts) is a compressed file no import points to.
  outputFileTracingIncludes: Object.fromEntries(["/api/print-file", "/api/cron/orders"].map((route) => [route, ["./node_modules/.pnpm/@sparticuz+chromium@*/node_modules/@sparticuz/chromium/bin/**/*"]])),
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn.esawebb.org" },
      { protocol: "https", hostname: "mast.stsci.edu", pathname: "/portal/Download/file" },
    ],
    // MAST previews can be 14k px wide; give the optimizer room.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // 97: the wall behind the poster on the home page, stretched over the whole screen, keeps its grain
    qualities: [60, 75, 85, 90, 97],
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
