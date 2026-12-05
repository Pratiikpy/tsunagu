import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import { unlockConfigFromJson, type UnlockConfig } from "@tsunagu/core";
import { blocks, paymentRequests } from "@tsunagu/db";
import { db } from "./server";

export interface UnlockBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: UnlockConfig; userId: string }

export async function listUnlockBlocks(userId: string, opts: { liveOnly: boolean }): Promise<UnlockBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "unlock"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  const out: UnlockBlockView[] = [];
  for (const r of rows) {
    const config = unlockConfigFromJson(r.config);
    if (!config || r.status === "archived") continue;
    if (opts.liveOnly && !config.assetId) continue;
    out.push({ id: r.id, title: r.title, status: r.status, config, userId: r.userId });
  }
  return out;
}

export async function unlockBlock(id: string): Promise<UnlockBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(blocks).where(and(eq(blocks.id, id), eq(blocks.type, "unlock"), ne(blocks.status, "archived")));
  const config = r ? unlockConfigFromJson(r.config) : null;
  return r && config ? { id: r.id, title: r.title, status: r.status as UnlockBlockView["status"], config, userId: r.userId } : null;
}

/** This person's paid purchase of an unlock block, newest first; null if they have not bought it. */
export async function paidUnlock(userId: string, blockId: string) {
  const [r] = await db.select({ id: paymentRequests.id, paymentHash: paymentRequests.paymentHash, status: paymentRequests.status }).from(paymentRequests)
    .where(and(eq(paymentRequests.payerUserId, userId), eq(paymentRequests.blockId, blockId), eq(paymentRequests.purpose, "unlock"), eq(paymentRequests.status, "paid")));
  return r ?? null;
}
