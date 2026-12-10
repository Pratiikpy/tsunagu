import "server-only";
import { eq } from "drizzle-orm";
import { blocks, campaigns } from "@tsunagu/db";
import { db } from "./server";
import { resolveRefAmong, shortRefAmong, UUID } from "./short-ref-core";

async function blockIdsOf(userId: string): Promise<string[]> {
  return (await db.select({ id: blocks.id }).from(blocks).where(eq(blocks.userId, userId))).map((b) => b.id);
}

async function campaignIdsOf(userId: string): Promise<string[]> {
  return (await db.select({ id: campaigns.id }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id)).where(eq(blocks.userId, userId))).map((c) => c.id);
}

/**
 * A block's `?b=` value as written in a link: undefined when there is none, the id for a full id or a
 * short reference among her blocks, and null when it names nothing (the page answers not found).
 */
export async function resolveBlockRef(userId: string, ref: string | undefined): Promise<string | null | undefined> {
  if (!ref) return undefined;
  if (UUID.test(ref.toLowerCase())) return ref.toLowerCase();
  return resolveRefAmong(ref, await blockIdsOf(userId));
}

/** An order's id from its link: a full id, or a short reference among her orders and goals; null when it names nothing. */
export async function resolveCampaignRef(userId: string, ref: string): Promise<string | null> {
  if (UUID.test(ref.toLowerCase())) return ref.toLowerCase();
  return resolveRefAmong(ref, await campaignIdsOf(userId));
}

/** The short reference for one of her blocks, for a link she shares. */
export async function blockShortRef(userId: string, blockId: string): Promise<string> {
  return shortRefAmong(blockId, await blockIdsOf(userId));
}

/** The short reference for one of her orders or goals, for a link she shares. */
export async function campaignShortRef(userId: string, campaignId: string): Promise<string> {
  return shortRefAmong(campaignId, await campaignIdsOf(userId));
}
