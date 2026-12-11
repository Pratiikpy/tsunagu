import { VIEW_RECONCILE_MS } from "@tsunagu/payments";
import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { campaignView, joiners, releaseDeadJoins } from "@/lib/campaigns";
import { currentUser, payments, pocketSettings, rp } from "@/lib/server";
import { OrderDetail } from "./OrderDetail";
import { OrganizerTools } from "./OrganizerTools";
import { joinersWithDetails, joinSetupOf } from "@/lib/join-details";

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
  // The organizer's tools (ADR-192): quantities, choices, answers, letting one go, marking sent, the sheet.
  const open = view.status === "open" && Date.parse(view.deadline) > Date.now();
  const tools = view.kind === "group_order"
    ? <OrganizerTools campaignId={view.id} status={view.status} open={open} joiners={await joinersWithDetails(id)} ask={await joinSetupOf(id)} settings={pocketSettings} rpId={rp.id} />
    : null;
  return <OrderDetail view={view} joiners={await joiners(id)} settings={pocketSettings} rpId={rp.id} tools={tools} />;
}
