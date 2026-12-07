import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A separate build folder lets a second copy (the testnet QA app) run while this one is rebuilt.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  poweredByHeader: false,
  serverExternalPackages: ["pg"],
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      // No page may be framed, except the embed cards: they show a price and open the real page in
      // a new tab, so they hold nothing a framing site could click through.
      { source: "/((?!embed/).*)", headers: [...common, { key: "X-Frame-Options", value: "DENY" }] },
      // The page's Content Security Policy (and its frame-ancestors) comes from proxy.ts.
      { source: "/embed/:path*", headers: common },
      // A creator's public page opened as the builder's live preview may be framed by Tsunagu
      // itself, never by another site (proxy.ts sets frame-ancestors 'self' for the same request).
      { source: "/:handle", has: [{ type: "query", key: "preview", value: "1" }], headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};

export default nextConfig;
