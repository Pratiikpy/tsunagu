import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { campaignView, myPlace } from "@/lib/campaigns";
import { currentUser, payments, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../../data";
import { listBlocks } from "@/lib/blocks";
import { FillProof } from "./FillProof";
import { JoinOrder } from "./JoinOrder";

type Props = { params: Promise<{ handle: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const v = await campaignView((await params).id);
  return { title: v ? `Join ${v.creatorName}'s group order` : "Not found" };
}

/** Join a group order (V3Join), then see it held (V3Held), paid (V3Filled) or returned. */
export default async function OrderPage({ params }: Props) {
  const { handle, id } = await params;
  const c = await findCreator(handle);
  if (!c) notFound();
  await payments.reconcileCampaign(id).catch(() => null);
  const view = await campaignView(id);
  if (!view || view.creatorId !== c.id) notFound();
  const user = await currentUser();
  const place = user ? await myPlace(id, user.id) : null;
  const hasTreat = (await listBlocks(c.id, { liveOnly: true })).length > 0;
  return (
    <div className={`phone theme-${c.theme}`}>
      <JoinOrder view={view} avatar={c.avatar} hasTreat={hasTreat} place={place} signedIn={Boolean(user)} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id} />
      {(view.status === "settling" || view.status === "partial" || view.status === "complete") && (
        <div style={{ padding: "0 16px 24px" }}><FillProof campaignId={view.id} asset={view.assetId} /></div>
      )}
    </div>
  );
}
