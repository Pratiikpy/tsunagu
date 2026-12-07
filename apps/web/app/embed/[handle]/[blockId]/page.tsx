import { formatAmount } from "@tsunagu/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { blocks, campaigns } from "@tsunagu/db";
import { campaignView } from "@/lib/campaigns";
import { db, rp } from "@/lib/server";
import { shopBlock, unitsLeft, unitsTaken } from "@/lib/shop";
import { findCreator } from "../../../[handle]/data";

export const metadata: Metadata = { title: "Tsunagu", robots: { index: false } };

type Props = { params: Promise<{ handle: string; blockId: string }> };

/** A group order or goal's card: what it is, how full, and a way to join on Tsunagu. */
async function orderCard(creatorId: string, blockId: string) {
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return null;
  const [row] = await db.select({ id: campaigns.id }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.id, blockId), eq(blocks.userId, creatorId), eq(blocks.status, "live"))).orderBy(desc(campaigns.createdAt)).limit(1);
  const view = row ? await campaignView(row.id) : null;
  return view && view.kind !== "ask" ? view : null;
}

/**
 * The embed card a creator puts on her own site. It shows the item and price and opens the real
 * page in a new tab to pay: passkeys and the pocket never run inside someone else's frame.
 */
export default async function EmbedCard({ params }: Props) {
  const { handle, blockId } = await params;
  const c = await findCreator(handle);
  if (!c) notFound();
  const block = await shopBlock(blockId);
  if (block && block.userId === c.id && block.status === "live") {
    const left = unitsLeft(block.config, await unitsTaken(block.id));
    return (
      <main className={`embed-card theme-${c.theme}`}>
        <span className="sub">tsunagu/{c.handle}</span>
        <strong className="display" style={{ fontSize: 18 }}>{block.title}</strong>
        <span className="sub">{formatAmount(block.config.price, block.asset)}{left !== null ? ` · ${left === 0 ? "sold out" : `${left} left`}` : ""}</span>
        <a className="btn" href={`${rp.origin}/${c.handle}/shop?b=${block.id}`} target="_blank" rel="noopener noreferrer">{left === 0 ? "See item" : "Buy on Tsunagu"}</a>
      </main>
    );
  }
  const order = await orderCard(c.id, blockId);
  if (!order) notFound();
  const open = (order.status === "open" || order.status === "filled") && Date.parse(order.deadline) > Date.now();
  const isGoal = order.kind === "goal" && order.targetAmount !== null;
  const progress = isGoal
    ? `${formatAmount(BigInt(order.heldAmount), order.assetId)} of ${formatAmount(BigInt(order.targetAmount as string), order.assetId)}`
    : `${order.joined} of ${order.target} joined · ${formatAmount(BigInt(order.unitPrice), order.assetId)} each`;
  return (
    <main className={`embed-card theme-${c.theme}`}>
      <span className="sub">tsunagu/{c.handle} · {isGoal ? "goal" : "group order"}</span>
      <strong className="display" style={{ fontSize: 18 }}>{order.title}</strong>
      <span className="sub">{progress}{open ? "" : " · closed"}</span>
      <span className="sub">Money is held, not sent, until it {isGoal ? "reaches its goal" : "fills"}.</span>
      <a className="btn" href={`${rp.origin}/${c.handle}/order/${order.id}`} target="_blank" rel="noopener noreferrer">{open ? (isGoal ? "Help on Tsunagu" : "Join on Tsunagu") : "See it on Tsunagu"}</a>
    </main>
  );
}
