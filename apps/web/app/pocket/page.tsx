import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { heldForFan } from "@/lib/campaigns";
import { recentActivity } from "./activity";
import { PocketScreen } from "./PocketScreen";

export const metadata: Metadata = { title: "Your pocket" };

export default async function PocketPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const held = await heldForFan(user.id);
  const heldTotal = held.reduce((s, h) => s + BigInt(h.paid), 0n).toString();
  return <PocketScreen settings={pocketSettings} rpId={rp.id} activity={await recentActivity(user.id)} held={{ count: held.length, total: heldTotal }} />;
}
