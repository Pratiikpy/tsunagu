import "server-only";
import { ccc } from "@ckb-ccc/core";
import { assetOf, type AssetId, type LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { createHash } from "node:crypto";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { unlockConfigFromJson, type UnlockConfig } from "@tsunagu/core";
import { blocks, paymentRequests } from "@tsunagu/db";
import { db } from "./server";

export interface UnlockBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: UnlockConfig; local?: LocalPricing | null; userId: string;
  /** What buyers pay in: CKB, or RUSD when the creator chose it. */
  asset: AssetId }

export async function listUnlockBlocks(userId: string, opts: { liveOnly: boolean }): Promise<UnlockBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "unlock"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  const out: UnlockBlockView[] = [];
  for (const r of rows) {
    const config = unlockConfigFromJson(r.config);
    if (!config || r.status === "archived") continue;
    if (opts.liveOnly && !config.assetId) continue;
    out.push({ id: r.id, title: r.title, status: r.status, config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) });
  }
  return todayPrices(out);
}

export async function unlockBlock(id: string): Promise<UnlockBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(blocks).where(and(eq(blocks.id, id), eq(blocks.type, "unlock"), ne(blocks.status, "archived")));
  const config = r ? unlockConfigFromJson(r.config) : null;
  const view = r && config ? { id: r.id, title: r.title, status: r.status as UnlockBlockView["status"], config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) } : null;
  return view ? ((await todayPrices([view]))[0] ?? view) : null;
}

/** This person's paid purchase of an unlock block, newest first; null if they have not bought it. */
export async function paidUnlock(userId: string, blockId: string) {
  const [r] = await db.select({ id: paymentRequests.id, paymentHash: paymentRequests.paymentHash, status: paymentRequests.status }).from(paymentRequests)
    .where(and(eq(paymentRequests.payerUserId, userId), eq(paymentRequests.blockId, blockId), eq(paymentRequests.purpose, "unlock"), eq(paymentRequests.status, "paid")));
  return r ?? null;
}

/**
 * The payer's own unlock request whose hash the secret opens, or null. Holding the secret is proof
 * of payment: the creator's pocket reveals it only when the payment settles (ADR-20, as the apps
 * API's proof, ADR-22).
 */
export async function provenUnlock(userId: string, blockId: string, secret: string | null) {
  if (!secret || !/^0x[0-9a-f]{64}$/i.test(secret)) return null;
  const hash = ccc.hashCkb(secret.toLowerCase());
  const [r] = await db.select({ id: paymentRequests.id, paymentHash: paymentRequests.paymentHash, status: paymentRequests.status }).from(paymentRequests)
    .where(and(eq(paymentRequests.payerUserId, userId), eq(paymentRequests.blockId, blockId), eq(paymentRequests.purpose, "unlock"), eq(paymentRequests.paymentHash, hash)));
  return r && !["failed", "refunded", "expired"].includes(r.status) ? r : null;
}

/**
 * An unlock bought with Lightning (PLAN 10.1), proved by its payment's secret: the fan has no
 * account, and the secret is what their Lightning wallet holds as proof of payment. It is a
 * SHA-256 preimage (the CCH and LND only know SHA-256), and only a paid request counts.
 */
export async function lightningUnlock(blockId: string, secret: string | null) {
  if (!secret || !/^0x[0-9a-f]{64}$/i.test(secret)) return null;
  const hash = `0x${createHash("sha256").update(Buffer.from(secret.slice(2), "hex")).digest("hex")}`;
  const [r] = await db.select({ id: paymentRequests.id, status: paymentRequests.status }).from(paymentRequests)
    .where(and(isNull(paymentRequests.payerUserId), eq(paymentRequests.blockId, blockId), eq(paymentRequests.purpose, "unlock"), eq(paymentRequests.paymentHash, hash), eq(paymentRequests.hashAlgorithm, "sha256")));
  return r?.status === "paid" ? r : null;
}
