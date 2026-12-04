import type { Metadata, Viewport } from "next";
import { Klee_One, Mochiy_Pop_One, Zen_Maru_Gothic } from "next/font/google";
import "./globals.css";
import { OfflineBanner } from "./OfflineBanner";

const mochiy = Mochiy_Pop_One({ weight: "400", subsets: ["latin"], variable: "--font-mochiy", display: "swap" });
const klee = Klee_One({ weight: ["600"], subsets: ["latin"], variable: "--font-klee", display: "swap" });
const zen = Zen_Maru_Gothic({ weight: ["500", "700", "900"], subsets: ["latin"], variable: "--font-zen", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Tsunagu", template: "%s · Tsunagu" },
  description: "One link. Every way to get paid. Straight to you.",
};
export const viewport: Viewport = { themeColor: "#FBF6EE", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${mochiy.variable} ${zen.variable} ${klee.variable}`}>
      <body>
        <OfflineBanner />
        {children}
      </body>
    </html>
  );
}
