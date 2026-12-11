import { orderMetadata } from "@/lib/page-previews";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { formatAmount } from "@tsunagu/core";
import { blocks } from "@tsunagu/db";
import { campaignView, closedFacts, myPlace, otherOpenCampaigns, type CampaignView } from "@/lib/campaigns";
import { currentUser, db, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../../data";
import { listAskBlocks, listBlocks } from "@/lib/blocks";
import { FillProof } from "./FillProof";
import { JoinOrder } from "./JoinOrder";
import { joinSetupOf, myJoinDetails, trackRecord } from "@/lib/join-details";
import { trackRecordLine } from "@tsunagu/core";
import { resolveCampaignRef } from "@/lib/short-ref";
import { hasPocket } from "@/lib/fan";
import { refreshOrderForView } from "@/lib/order-refresh";
import { orderLocalPrices } from "@/lib/order-local-db";
import { orderCreatorPrice } from "@/lib/order-local";
import type { ClosedOrderData, NextStep } from "./ClosedOrder";

type Props = { params: Promise<{ handle: string; id: string }> };

/** Other orders shown as a way on from a closed one: enough to choose from, and the screen still fits. */
const OTHER_ORDERS = 2;
const HOUR = 3_600_000;
/** What each kind of live block is called in "See everything on X's page". */
const OFFER: Record<string, string> = { tip: "treats", unlock: "unlocks", membership: "a club", shop_item: "a shop", metered: "stories", ask: "questions", group_order: "group orders" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, id: ref } = await params;
  return orderMetadata(handle, ref);
}

/** "closes in 4 days": relative, so it reads right in any time zone. */
function closesIn(deadline: string): string {
  const hours = Math.max(1, Math.round((Date.parse(deadline) - Date.now()) / HOUR));
  if (hours < 24) return `closes in ${hours} h`;
  const days = Math.round(hours / 24);
  return `closes in ${days} day${days === 1 ? "" : "s"}`;
}

function listWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Why it closed and where to go next (F_Expired), all from the creator's live records. */
async function closedOrder(view: CampaignView): Promise<ClosedOrderData> {
  const [facts, others, askBlocks, liveTypes] = await Promise.all([
    closedFacts(view),
    otherOpenCampaigns(view.creatorId, view.id),
    listAskBlocks(view.creatorId, { liveOnly: true }),
    db.selectDistinct({ type: blocks.type }).from(blocks).where(and(eq(blocks.userId, view.creatorId), eq(blocks.status, "live"))),
  ]);
  const next: NextStep[] = others.slice(0, OTHER_ORDERS).map((o) => ({
    key: o.id, kind: "order", href: `/${o.handle}/order/${o.id}`,
    title: o.kind === "goal" ? `Help with ${o.title}` : `Join ${o.title} instead`,
    sub: `${o.kind === "goal" ? "A goal" : "A group order"} · ${closesIn(o.deadline)}`,
    price: o.kind === "goal" ? `from ${formatAmount(BigInt(o.unitPrice), o.assetId)}` : formatAmount(BigInt(o.unitPrice), o.assetId),
  }));
  const ask = askBlocks[0];
  if (ask) {
    const days = `${ask.config.daysToAnswer} day${ask.config.daysToAnswer === 1 ? "" : "s"}`;
    next.push({
      key: ask.id, kind: "ask", href: `/${view.handle}/ask?b=${ask.id}`,
      title: ask.config.kind === "booking" ? `Book time with ${view.creatorName}` : ask.config.kind === "commission" ? `Ask ${view.creatorName} to make something` : `Ask ${view.creatorName} about it`,
      sub: ask.config.kind === "booking" ? "Paid only once the session happens" : `${ask.config.kind === "commission" ? "Delivered" : "Answered"} in ${days} or it comes back`,
      price: formatAmount(ask.config.price, ask.asset),
    });
  }
  const offers = liveTypes.map((t) => OFFER[t.type]).filter((w): w is string => Boolean(w));
  const sub = offers.length ? listWords(offers) : `Everything ${view.creatorName} offers`;
  next.push({ key: "page", kind: "page", href: `/${view.handle}`, title: `See everything on ${view.creatorName}'s page`, sub: sub.charAt(0).toUpperCase() + sub.slice(1), price: null });
  return { facts, next };
}

/** Join a group order (V3Join), then see it held (V3Held), paid (V3Filled), returned, or closed (F_Expired). */
export default async function OrderPage({ params }: Props) {
  const { handle, id: ref } = await params;
  const c = await findCreator(handle);
  if (!c) notFound();
  // A shared link may carry a short reference instead of the full id (QA visual audit #26).
  const id = await resolveCampaignRef(c.id, ref);
  if (!id) notFound();
  // Up to date with the hub, shared between views and capped in time (lib/order-refresh.ts).
  await refreshOrderForView(id);
  const view = await campaignView(id);
  if (!view || view.creatorId !== c.id) notFound();
  const user = await currentUser();
  const place = user ? await myPlace(id, user.id) : null;
  const hasTreat = (await listBlocks(c.id, { liveOnly: true })).length > 0;
  const open = (view.status === "open" || view.status === "filled") && Date.parse(view.deadline) > Date.now();
  const closed = open || view.kind === "ask" ? null : await closedOrder(view);
  const own = (await orderLocalPrices([view.blockId])).get(view.blockId) ?? null;
  const ownMoney = own ? { unit: orderCreatorPrice(own, view.kind === "goal" ? "minShare" : "unitPrice"), target: orderCreatorPrice(own, "targetAmount") } : null;
  return (
    <div className={`phone theme-${c.theme}`}>
      <JoinOrder view={view} avatar={c.avatar} hasTreat={hasTreat} place={place} signedIn={Boolean(user)} hasPocket={user ? await hasPocket(user.id) : false} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id} closed={closed}
        joinAsk={await joinSetupOf(view.id)} record={trackRecordLine(await trackRecord(c.id))} delivery={user ? await myJoinDetails(view.id, user.id) : null} ownMoney={ownMoney} />
      {(view.status === "settling" || view.status === "partial" || view.status === "complete") && (
        <div style={{ padding: "0 16px 24px" }}><FillProof campaignId={view.id} asset={view.assetId} /></div>
      )}
    </div>
  );
}
