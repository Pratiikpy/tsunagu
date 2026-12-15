import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { siteFacts } from "./_landing/facts";
import { Landing } from "./_landing/Landing";
import { ogImagePath, previewMetadata } from "@/lib/preview";

// The landing's own words; link-preview plumbing from ADR-197.
export const metadata: Metadata = previewMetadata({
  path: "/", image: ogImagePath("site"),
  title: "Tsunagu: group orders where nobody's charged until it fills",
  description: "Run a group order, pre-order or goal from one link. Everyone's money is held in their own pocket and moves only when the order fills; if it doesn't, it goes back to them. Tips, a shop and memberships on the same page.",
});

/** Signed in: your page builder. Otherwise: what Tsunagu is. */
export default async function Root() {
  if (await currentUser()) redirect("/home");
  // Fee, minimum pocket, network and RUSD are read from this deployment (ADR-86, ADR-180).
  return <Landing facts={siteFacts()} />;
}
