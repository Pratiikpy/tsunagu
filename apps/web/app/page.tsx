import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { Landing } from "./_landing/Landing";

export const metadata: Metadata = {
  title: "Tsunagu: one link, every way to get paid",
  description: "Sell, unlock, take tips and memberships, charge by the chapter and run group orders from one page anyone can pay, with money that waits until the deal happens.",
};

/** Signed in: your page builder. Otherwise: what Tsunagu is. */
export default async function Root() {
  if (await currentUser()) redirect("/home");
  return <Landing />;
}
