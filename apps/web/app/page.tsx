import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { siteFacts } from "./_landing/facts";
import { Landing } from "./_landing/Landing";
import { ogImagePath, previewMetadata } from "@/lib/preview";

// The landing's own words; link-preview plumbing from ADR-197.
export const metadata: Metadata = previewMetadata({
  path: "/", image: ogImagePath("site"),
  title: "Tsunagu: money that waits until everyone's in",
  description: "Group orders, pre-orders and goals from one link. Everyone's money waits in their own pocket, not the organizer's and not ours, and moves only when the group is complete. If it isn't, it goes back.",
});

/** Signed in: your page builder. Otherwise: what Tsunagu is. */
export default async function Root() {
  if (await currentUser()) redirect("/home");
  // Fee, minimum pocket, network and RUSD are read from this deployment (ADR-86, ADR-180).
  return <Landing facts={siteFacts()} />;
}
