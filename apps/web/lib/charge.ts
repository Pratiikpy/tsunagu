import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { platformFee } from "@tsunagu/core";
import { hashPool, paymentRequests } from "@tsunagu/db";
import { decryptToken, gateway, pocketSettings, type db as Db } from "./server";

type Tx = Parameters<Parameters<typeof Db.transaction>[0]>[0];

export interface ChargeInput {
  payeeUserId: string;
  payerUserId: string;
  blockId: string | null;
  purpose: string;
  /** What the payer is shown and pays; the payee receives it less the network fee. */
  price: bigint;
  description: string;
  payeeToken: string;
  idempotencyKey: string;
  /** Only use a pooled hash that carries this sealed key (unlocks and chapters). */
  requireWrapFor?: string;
}

/**
 * Create an instant payment request on one of the payee's pooled hashes, inside the caller's
 * transaction: claim the hash (skipping ones another buyer holds), create the hub invoice, record
 * the request. Returns null when the payee has no free hash, which means they must open Tsunagu.
 */
export async function createInstantCharge(tx: Tx, c: ChargeInput) {
  const filters: SQL[] = [eq(hashPool.userId, c.payeeUserId), isNull(hashPool.usedByRequestId)];
  if (c.requireWrapFor) filters.push(sql`${hashPool.wrappedKeys} ? ${c.requireWrapFor}`);
  const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
    .where(and(...filters)).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
  if (!slot) return null;
  const { fee, payeeAmount } = platformFee(c.price, pocketSettings.platformFeeBasisPoints);
  const invoice = (await gateway.tenant("new_invoice", [{
    amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: c.description.slice(0, 120), expiry: "0xe10",
    allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
  }], decryptToken(c.payeeToken))) as { invoice_address: string };
  const [req] = await tx.insert(paymentRequests).values({
    payeeUserId: c.payeeUserId, payerUserId: c.payerUserId, blockId: c.blockId, purpose: c.purpose, paymentHash: slot.hash,
    invoiceAddress: invoice.invoice_address, assetId: "ckb", assetAmount: payeeAmount, kind: "instant",
    expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: c.idempotencyKey,
  }).returning();
  if (!req) throw new Error("payment request insert returned nothing");
  await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
  return req;
}
