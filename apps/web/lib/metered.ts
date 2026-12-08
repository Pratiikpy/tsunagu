import "server-only";
import { ccc } from "@ckb-ccc/core";
import { assetOf, type AssetId, type LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { meteredConfigFromJson, type MeteredConfig } from "@tsunagu/core";
import { blocks, chapterPurchases, freeChapterListeners, paymentRequests } from "@tsunagu/db";
import { db, payments } from "./server";

export interface MeteredBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: MeteredConfig; local?: LocalPricing | null; userId: string;
  /** What buyers pay in: CKB, or RUSD when the creator chose it. */
  asset: AssetId }

export async function listMeteredBlocks(userId: string, opts: { liveOnly: boolean }): Promise<MeteredBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "metered"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  return todayPrices(rows.flatMap((r) => {
    const config = meteredConfigFromJson(r.config);
    if (!config || r.status === "archived" || (opts.liveOnly && config.chapters.length < 2)) return [];
    return [{ id: r.id, title: r.title, status: r.status, config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) }];
  }));
}

export async function meteredBlock(id: string): Promise<MeteredBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(blocks).where(and(eq(blocks.id, id), eq(blocks.type, "metered"), ne(blocks.status, "archived")));
  const config = r ? meteredConfigFromJson(r.config) : null;
  const view = r && config ? { id: r.id, title: r.title, status: r.status as MeteredBlockView["status"], config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) } : null;
  return view ? ((await todayPrices([view]))[0] ?? view) : null;
}

/** Chapters this listener has paid for, with payments still under way recomputed from the hub. */
export async function paidChapters(userId: string, assetIds: string[]): Promise<{ paid: Map<string, { requestId: string; paymentHash: string }>; pending: Set<string> }> {
  const paid = new Map<string, { requestId: string; paymentHash: string }>();
  const pending = new Set<string>();
  if (assetIds.length === 0) return { paid, pending };
  const rows = await db.select({ assetId: chapterPurchases.mediaAssetId, requestId: paymentRequests.id, status: paymentRequests.status, hash: paymentRequests.paymentHash, expiresAt: paymentRequests.expiresAt })
    .from(chapterPurchases).innerJoin(paymentRequests, eq(chapterPurchases.paymentRequestId, paymentRequests.id))
    .where(and(eq(chapterPurchases.buyerUserId, userId), inArray(chapterPurchases.mediaAssetId, assetIds)));
  for (const r of rows) {
    const status = ["open", "waiting", "held"].includes(r.status) ? ((await payments.reconcile(r.requestId).catch(() => null)) ?? r.status) : r.status;
    if (status === "paid") paid.set(r.assetId, { requestId: r.requestId, paymentHash: r.hash });
    else if (["open", "waiting", "held"].includes(status) && r.expiresAt > new Date()) pending.add(r.assetId);
  }
  return { paid, pending };
}

/**
 * The listener's purchase of this chapter whose hash the secret opens, or null. Holding the secret
 * proves the payment settled (the creator's pocket reveals it only then), so a chapter just bought
 * opens without waiting for the hub's record of it.
 */
export async function provenChapter(userId: string, assetId: string, secret: string | null): Promise<{ requestId: string; paymentHash: string; status: string } | null> {
  if (!secret || !/^0x[0-9a-f]{64}$/i.test(secret)) return null;
  const hash = ccc.hashCkb(secret.toLowerCase());
  const [r] = await db.select({ requestId: paymentRequests.id, paymentHash: paymentRequests.paymentHash, status: paymentRequests.status })
    .from(chapterPurchases).innerJoin(paymentRequests, eq(chapterPurchases.paymentRequestId, paymentRequests.id))
    .where(and(eq(chapterPurchases.buyerUserId, userId), eq(chapterPurchases.mediaAssetId, assetId), eq(paymentRequests.paymentHash, hash)));
  return r && !["failed", "refunded", "expired"].includes(r.status) ? r : null;
}

/** Chapters of one story this person opened while they were free: theirs to keep (ADR-42). */
export async function keptFreeChapters(userId: string, blockId: string): Promise<Set<string>> {
  const rows = await db.select({ assetId: freeChapterListeners.mediaAssetId }).from(freeChapterListeners)
    .where(and(eq(freeChapterListeners.userId, userId), eq(freeChapterListeners.blockId, blockId)));
  return new Set(rows.map((r) => r.assetId));
}
