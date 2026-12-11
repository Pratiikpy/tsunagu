import { VIEW_RECONCILE_MS } from "@tsunagu/payments";
import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { campaignView, joiners, releaseDeadJoins } from "@/lib/campaigns";
import { currentUser, payments, pocketSettings, rp } from "@/lib/server";
import { OrderDetail } from "./OrderDetail";

export const metadata: Metadata = { title: "Group order" };

/** The creator's view of one group order (C_OrderDetail, C_Filled, C_CloseEarly, C_FilledDone). */
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const { id } = await params;
  if (/^[0-9a-f-]{36}$/.test(id)) await releaseDeadJoins({ campaignId: id }).catch(() => undefined);
  await payments.reconcileCampaign(id, Date.now(), { maxAgeMs: VIEW_RECONCILE_MS }).catch(() => null);
  const view = await campaignView(id);
  if (!view || view.creatorId !== user.id) notFound();
  return <OrderDetail view={view} joiners={await joiners(id)} settings={pocketSettings} rpId={rp.id} />;
}
