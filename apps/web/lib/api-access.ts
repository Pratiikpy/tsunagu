import "server-only";
import type { LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { and, asc, count, eq, gte, isNotNull, ne, sum } from "drizzle-orm";
import { apiAccessConfigFromJson, formatCkb, type ApiAccessConfig } from "@tsunagu/core";
import { blocks, paymentRequests } from "@tsunagu/db";
import { campaignView, liveCampaignIds } from "./campaigns";
import { db } from "./server";
import { listShopBlocks, unitsLeft, unitsTaken } from "./shop";
import { listUnlockBlocks } from "./unlocks";

export interface ApiBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: ApiAccessConfig; local?: LocalPricing | null; userId: string }

export async function listApiBlocks(userId: string, opts: { liveOnly: boolean }): Promise<ApiBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "api_access"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  return todayPrices(rows.flatMap((r) => {
    const config = apiAccessConfigFromJson(r.config);
    return config && r.status !== "archived" ? [{ id: r.id, title: r.title, status: r.status, config, local: localOf(r.config), userId: r.userId }] : [];
  }));
}

/** What a paid call returns: only the parts the creator chose to share. */
export async function apiPayload(userId: string, handle: string, config: ApiAccessConfig): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { creator: `tsunagu/${handle}`, generatedAt: new Date().toISOString() };
  if (config.scopes.includes("catalogue") || config.scopes.includes("stock")) {
    const shop = await listShopBlocks(userId, { liveOnly: true });
    const unlocks = await listUnlockBlocks(userId, { liveOnly: true });
    out.items = await Promise.all(shop.map(async (b) => ({
      id: b.id, kind: "shop_item", title: b.title,
      ...(config.scopes.includes("catalogue") ? { priceCkb: formatCkb(b.config.price), description: b.config.description, payLink: `/${handle}/shop?b=${b.id}` } : {}),
      ...(config.scopes.includes("stock") ? { left: unitsLeft(b.config, await unitsTaken(b.id)) } : {}),
    })));
    if (config.scopes.includes("catalogue")) out.unlocks = unlocks.map((b) => ({ id: b.id, title: b.title, priceCkb: formatCkb(b.config.price), kind: b.config.kind }));
  }
  if (config.scopes.includes("group_orders")) {
    const views = (await Promise.all((await liveCampaignIds(userId)).map((id) => campaignView(id)))).filter((v) => v !== null && v.kind !== "ask");
    out.groupOrders = views.map((v) => ({ id: v?.id, title: v?.title, joined: v?.joined, target: v?.target, deadline: v?.deadline, status: v?.status }));
  }
  return out;
}

/** Paid calls served this calendar month, and what reached the creator for them. */
export async function apiMonth(blockId: string): Promise<{ calls: number; earned: bigint }> {
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const [r] = await db.select({ calls: count(), earned: sum(paymentRequests.assetAmount) }).from(paymentRequests)
    .where(and(eq(paymentRequests.blockId, blockId), eq(paymentRequests.purpose, "api_call"), isNotNull(paymentRequests.consumedAt), gte(paymentRequests.consumedAt, start)));
  return { calls: r?.calls ?? 0, earned: BigInt(r?.earned ?? "0") };
}
