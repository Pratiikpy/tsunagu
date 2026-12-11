import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sumByAsset, totalsToStrings } from "@tsunagu/core";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { pocketSnapshot } from "@/lib/pocket-snapshot";
import { heldForFan } from "@/lib/campaigns";
import { recentActivity } from "./activity";
import { PocketScreen } from "./PocketScreen";

export const metadata: Metadata = { title: "Your pocket" };

export default async function PocketPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const held = await heldForFan(user.id);
  const heldTotals = totalsToStrings(sumByAsset(held.map((h) => ({ assetId: h.assetId, amount: BigInt(h.paid) }))));
  const [snapshot, activity] = await Promise.all([pocketSnapshot(user.id), recentActivity(user.id)]);
  return <PocketScreen settings={pocketSettings} rpId={rp.id} hasChannel={snapshot.hasChannel} lastKnown={snapshot.lastKnown} activity={activity} held={{ count: held.length, totals: heldTotals }} fan={!user.handle} />;
}
