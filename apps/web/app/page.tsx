import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { siteFacts } from "./_landing/facts";
import { Landing } from "./_landing/Landing";
import { previewMetadata } from "@/lib/preview";

// The landing's own words; link-preview plumbing from ADR-197.
export const metadata: Metadata = previewMetadata({
  path: "/", image: "/og-home.jpg",
  title: "Tsunagu: one link, every way to get paid",
  description: "Tips, a shop, memberships, group orders and a dozen more. Paid in seconds over the Fiber Network, into your own pocket. 1% fee.",
});

/** Signed in: your page builder. Otherwise: what Tsunagu is. */
export default async function Root() {
  if (await currentUser()) redirect("/home");
  // Fee, minimum pocket, network and RUSD are read from this deployment (ADR-86, ADR-180).
  return <Landing facts={siteFacts()} />;
}
