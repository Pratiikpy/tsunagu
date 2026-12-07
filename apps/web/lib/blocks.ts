import "server-only";
import { assetOf, type AssetId, type LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { askConfigFromJson, tipConfigFromJson, type AskConfig, type TipConfig } from "@tsunagu/core";
import { blocks, campaigns, memberships, paymentRequests, shopOrders } from "@tsunagu/db";
import { db } from "./server";

export interface TipBlockView {
  id: string;
  type: "tip";
  title: string;
  status: "draft" | "live" | "hidden";
  position: number;
  config: TipConfig; local?: LocalPricing | null;
  /** What fans pay in: CKB, or RUSD when the creator chose it. */
  asset: AssetId;
}

/** A person's blocks in page order. `liveOnly` for the public page. Archived blocks never show. */
export async function listBlocks(userId: string, opts: { liveOnly: boolean }): Promise<TipBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived"), inArray(blocks.type, ["tip"])))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  const out: TipBlockView[] = [];
  for (const r of rows) {
    const config = tipConfigFromJson(r.config);
    if (!config || r.status === "archived") continue; // a block we cannot read is never shown
    out.push({ id: r.id, type: "tip", title: r.title, status: r.status, position: r.position, config, local: localOf(r.config), asset: assetOf(r.currency) });
  }
  return todayPrices(out);
}

/** One live tip block of a creator, for payment checks and the treat sheet. */
export async function liveTipBlock(userId: string, blockId: string): Promise<TipBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return null;
  return (await listBlocks(userId, { liveOnly: true })).find((b) => b.id === blockId) ?? null;
}

/** Whether anyone has started paying through this block: requests, members, orders or questions. */
export async function hasPaymentHistory(blockId: string): Promise<boolean> {
  const found = await Promise.all([
    db.select({ id: paymentRequests.id }).from(paymentRequests).where(eq(paymentRequests.blockId, blockId)).limit(1),
    db.select({ id: memberships.id }).from(memberships).where(eq(memberships.blockId, blockId)).limit(1),
    db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.blockId, blockId)).limit(1),
    db.select({ id: shopOrders.id }).from(shopOrders).where(eq(shopOrders.blockId, blockId)).limit(1),
  ]);
  return found.some((rows) => rows.length > 0);
}

/**
 * Why a block's asset can't change any more, or null while it can: a block that has taken money
 * keeps its asset, because its payments, members and receipts are in it. The editor shows this
 * beside a disabled CKB/RUSD switch, and the server refuses the change with the same words.
 */
export async function assetLockReason(blockId: string, currency: string | null): Promise<string | null> {
  if (!(await hasPaymentHistory(blockId))) return null;
  const [was, other] = assetOf(currency) === "rusd" ? ["RUSD", "CKB"] : ["CKB", "RUSD"];
  return `This already has payments in ${was}, so it stays in ${was}. To take ${other}, add a new block.`;
}

export interface AskBlockView { id: string; type: "ask"; title: string; status: "draft" | "live" | "hidden"; config: AskConfig; local?: LocalPricing | null; asset: AssetId }

/** A creator's reply-or-refund blocks (questions), newest first. */
export async function listAskBlocks(userId: string, opts: { liveOnly: boolean }): Promise<AskBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "ask"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  const out: AskBlockView[] = [];
  for (const r of rows) {
    const config = askConfigFromJson(r.config);
    if (!config || r.status === "archived") continue;
    out.push({ id: r.id, type: "ask", title: r.title, status: r.status, config, local: localOf(r.config), asset: assetOf(r.currency) });
  }
  return todayPrices(out);
}
