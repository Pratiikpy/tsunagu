import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings } from "@/lib/server";
import { Landing } from "./_landing/Landing";
import { ogImagePath, previewMetadata } from "@/lib/preview";

// Link preview plumbing (ADR-197); the words are the landing's own.
export const metadata: Metadata = previewMetadata({
  title: "Tsunagu: one link, every way to get paid",
  description: "Sell, unlock, take tips and memberships, charge by the chapter and run group orders from one page anyone can pay, with money that waits until the deal happens.",
  path: "/", image: ogImagePath("site"),
});

/** Signed in: your page builder. Otherwise: what Tsunagu is. */
export default async function Root() {
  if (await currentUser()) redirect("/home");
  // Paying in RUSD is mentioned only where this deployment has it switched on.
  return <Landing rusd={Boolean(pocketSettings.rusd)} />;
}
