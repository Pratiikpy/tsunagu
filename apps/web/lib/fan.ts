import "server-only";
import { and, desc, eq, inArray, max } from "drizzle-orm";
import { assetOf, type AssetId } from "@tsunagu/core";
import { blocks, paymentRequests, users } from "@tsunagu/db";
import { activePocket } from "./payments";
import { db } from "./server";

/** A creator this person has paid or holds money for, newest first. */
export interface SupportedCreator { handle: string; name: string }

/** The creators a fan supports (paid, held or waiting), newest first, up to `limit`. */
export async function supportedCreators(userId: string, limit = 6): Promise<SupportedCreator[]> {
  const rows = await db.select({ handle: users.handle, name: users.displayName, last: max(paymentRequests.updatedAt) })
    .from(paymentRequests).innerJoin(users, eq(users.id, paymentRequests.payeeUserId))
    .where(and(eq(paymentRequests.payerUserId, userId), inArray(paymentRequests.status, ["paid", "held", "waiting"])))
    .groupBy(users.handle, users.displayName)
    .orderBy(desc(max(paymentRequests.updatedAt))).limit(limit);
  return rows.filter((r): r is typeof r & { handle: string } => Boolean(r.handle)).map((r) => ({ handle: r.handle, name: r.name || r.handle }));
}

/** A payment sent while its creator was away: on its way, not yet accepted (F-13). */
export interface WaitingPayment {
  id: string; handle: string; creator: string; what: string; purpose: string;
  amount: string; assetId: AssetId; returnsAt: string | null;
}

/** Payments this person sent that wait for the creator to come online; each returns by itself at `returnsAt`. */
export async function waitingForFan(userId: string): Promise<WaitingPayment[]> {
  const rows = await db.select({
    id: paymentRequests.id, purpose: paymentRequests.purpose, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee,
    assetId: paymentRequests.assetId, returnsAt: paymentRequests.lockExpiresAt, handle: users.handle, name: users.displayName, title: blocks.title,
  }).from(paymentRequests)
    .innerJoin(users, eq(users.id, paymentRequests.payeeUserId))
    .leftJoin(blocks, eq(blocks.id, paymentRequests.blockId))
    .where(and(eq(paymentRequests.payerUserId, userId), eq(paymentRequests.status, "waiting")))
    .orderBy(desc(paymentRequests.createdAt)).limit(50);
  return rows.filter((r) => r.handle).map((r) => ({
    id: r.id, handle: r.handle as string, creator: r.name || (r.handle as string), what: r.title ?? PURPOSE_WORD[r.purpose] ?? "A payment",
    purpose: r.purpose, amount: (r.amount + r.fee).toString(), assetId: assetOf(r.assetId), returnsAt: r.returnsAt?.toISOString() ?? null,
  }));
}

const PURPOSE_WORD: Record<string, string> = { tip: "A treat", shop: "A shop order", unlock: "An unlock", membership: "A club month", bill: "A bill", chapter: "A chapter" };

/**
 * Has this person a pocket at all (any device)? A pay sheet shown to someone without one leads with
 * setting one up rather than a pay button that can only refuse (F-3). Read from the database only:
 * whether this device can open it is learnt when paying, and the guide handles another device.
 */
export async function hasPocket(userId: string): Promise<boolean> {
  return Boolean((await activePocket(userId))?.tokenCiphertext);
}
