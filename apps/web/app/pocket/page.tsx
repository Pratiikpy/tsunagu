import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sumByAsset, totalsToStrings } from "@tsunagu/core";
import { activePocket } from "@/lib/payments";
import { currentUser, decryptToken, gateway, pocketSettings, rp } from "@/lib/server";
import { heldForFan } from "@/lib/campaigns";
import { recentActivity } from "./activity";
import { PocketScreen } from "./PocketScreen";

export const metadata: Metadata = { title: "Your pocket" };

/**
 * Does this person already have a live pocket channel, so opening it needs no wallet? Asked of the
 * hub with their own tenant token. Null when it can't be told (the opening then decides).
 */
async function hasLiveChannel(userId: string): Promise<boolean | null> {
  const pocket = await activePocket(userId);
  if (!pocket?.tokenCiphertext) return false;
  try {
    const r = (await gateway.tenant("list_channels", [{}], decryptToken(pocket.tokenCiphertext))) as { channels?: Array<{ state?: { state_name?: string } }> };
    return (r.channels ?? []).some((c) => c.state?.state_name !== "Closed" && c.state?.state_name !== "ShuttingDown");
  } catch {
    return null;
  }
}

export default async function PocketPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const held = await heldForFan(user.id);
  const heldTotals = totalsToStrings(sumByAsset(held.map((h) => ({ assetId: h.assetId, amount: BigInt(h.paid) }))));
  return <PocketScreen settings={pocketSettings} rpId={rp.id} hasChannel={await hasLiveChannel(user.id)} activity={await recentActivity(user.id)} held={{ count: held.length, totals: heldTotals }} />;
}
