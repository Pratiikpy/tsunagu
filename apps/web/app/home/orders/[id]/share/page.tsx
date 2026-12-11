import { VIEW_RECONCILE_MS } from "@tsunagu/payments";
import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { campaignView } from "@/lib/campaigns";
import { currentUser, payments, rp } from "@/lib/server";
import { campaignShortRef } from "@/lib/short-ref";
import { ShareOrder } from "./ShareOrder";

export const metadata: Metadata = { title: "Share your order" };

/**
 * Share a group order or goal (design board V3Share): shown right after publishing, and from the
 * order's Share button. Its link, QR code, the system share sheet and an embed card.
 */
export default async function ShareOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const { id } = await params;
  await payments.reconcileCampaign(id, Date.now(), { maxAgeMs: VIEW_RECONCILE_MS }).catch(() => null);
  const view = await campaignView(id);
  if (!view || view.creatorId !== user.id || view.kind === "ask") notFound();
  return (
    <ShareOrder id={view.id} kind={view.kind} title={view.title} status={view.status} joined={view.joined} target={view.target}
      targetAmount={view.targetAmount} heldAmount={view.heldAmount} assetId={view.assetId} left={timeLeft(view.deadline)}
      url={`${rp.origin}/${view.handle}/order/${await campaignShortRef(user.id, view.id)}`} embedUrl={`${rp.origin}/embed/${view.handle}/${view.blockId}`} />
  );
}

const HOUR = 3_600_000;

/** "5 days left" / "9 h left" / "closed": relative, so it reads right in any time zone. */
function timeLeft(deadline: string): string {
  const ms = Date.parse(deadline) - Date.now();
  if (ms <= 0) return "closed";
  if (ms < 24 * HOUR) return `${Math.max(1, Math.round(ms / HOUR))} h left`;
  const days = Math.round(ms / (24 * HOUR));
  return `${days} day${days === 1 ? "" : "s"} left`;
}
