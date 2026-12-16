import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./states.css";
import "./shell.css";
import "./fan.css";
import { OfflineBanner } from "./OfflineBanner";
import { NavigationLoading } from "./_ui/NavigationLoading";
import { ogImagePath, siteOrigin } from "@/lib/preview";

// Self-hosted subsets (scripts/jp-font-subset.py): Latin, currency signs and the Japanese the app
// shows. Google's slices of these Japanese families made a cold landing load 5.3 MB in 266 requests.
// Licences: app/fonts/OFL-*.txt. Text outside the subsets (a note in another script) uses system fonts.
const mochiy = localFont({ src: "./fonts/mochiy-400.woff2", weight: "400", variable: "--font-mochiy", display: "swap" });
const zen = localFont({
  src: [{ path: "./fonts/zen-500.woff2", weight: "500" }, { path: "./fonts/zen-700.woff2", weight: "700" }, { path: "./fonts/zen-900.woff2", weight: "900" }],
  variable: "--font-zen", display: "swap",
});
const klee = localFont({ src: "./fonts/klee-600.woff2", weight: "600", variable: "--font-klee", display: "swap", preload: false });

/**
 * Read per request, so the public origin is the one this server answers on (RP_ORIGIN), never the
 * one it was built with: previews and canonical links need absolute addresses (ADR-197).
 */
export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(siteOrigin()),
    title: { default: "Tsunagu", template: "%s · Tsunagu" },
    description: "Nobody's charged until the order fills. One link for group orders, tips, a shop, memberships and every other way to get paid, on the Fiber Network.",
    applicationName: "Tsunagu",
    openGraph: { siteName: "Tsunagu", type: "website", images: [{ url: ogImagePath("site"), width: 1200, height: 630, alt: "Tsunagu" }] },
    twitter: { card: "summary_large_image", site: "@usetsunagu", images: [ogImagePath("site")] },
  };
}
export const viewport: Viewport = { themeColor: "#FBF6EE", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${mochiy.variable} ${zen.variable} ${klee.variable}`}>
      <body>
        <OfflineBanner />
        {children}
        <NavigationLoading />
      </body>
    </html>
  );
}
