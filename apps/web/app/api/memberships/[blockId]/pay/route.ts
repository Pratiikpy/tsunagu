import { and, eq, isNull } from "drizzle-orm";
import { platformFee, RENEW_OPENS_MS } from "@tsunagu/core";
import { hashPool, memberships, paymentRequests, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { membershipBlock, memberView } from "@/lib/memberships";
import { activePocket, isConnected } from "@/lib/payments";
import { db, decryptToken, gateway, jsonError, log, payments, pocketSettings, requireUser } from "@/lib/server";

/**
 * Join, or approve this month's renewal (F_Club, F_ClubRenew). Nothing is ever charged without the
 * member pressing this: there is no automatic renewal. A month can be paid only once it is due.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await membershipBlock((await params).blockId);
  if (!block || block.status !== "live") return jsonError(404, "This club isn't open right now");
  if (block.userId === user.id) return jsonError(400, "You can't join your own club");
  const now = await memberView(user.id, block.id);
  if (now.state === "active") {
    const opens = new Date(Date.parse(now.periodEnd as string) - RENEW_OPENS_MS);
    return jsonError(409, `You're a member until ${now.periodEnd?.slice(0, 10)}. Renewal opens on ${opens.toISOString().slice(0, 10)}.`);
  }
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await activePocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  const price = block.config.price;
  const { fee, payeeAmount } = platformFee(price, pocketSettings.platformFeeBasisPoints);
  try {
    const out = await db.transaction(async (tx) => {
      const [m] = await tx.insert(memberships).values({ blockId: block.id, memberUserId: user.id })
        .onConflictDoUpdate({ target: [memberships.blockId, memberships.memberUserId], set: { updatedAt: new Date() } }).returning();
      if (!m) throw new Error("membership upsert returned nothing");
      const [locked] = await tx.select().from(memberships).where(eq(memberships.id, m.id)).for("update");
      if (locked?.renewalRequestId) {
        const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, locked.renewalRequestId));
        if (prev && ["open", "waiting", "held"].includes(prev.status) && prev.expiresAt > new Date()) return { req: prev };
      }
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool)
        .where(and(eq(hashPool.userId, block.userId), isNull(hashPool.usedByRequestId))).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) return null;
      const invoice = (await gateway.tenant("new_invoice", [{
        amount: `0x${payeeAmount.toString(16)}`, currency: "Fibd", description: `${block.title} (one month)`, expiry: "0xe10",
        allow_trampoline_routing: true, final_expiry_delta: "0x5265c00", payment_hash: slot.hash, hash_algorithm: "ckb_hash",
      }], decryptToken(creatorPocket.tokenCiphertext as string))) as { invoice_address: string };
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: block.userId, payerUserId: user.id, blockId: block.id, purpose: "membership", paymentHash: slot.hash, invoiceAddress: invoice.invoice_address,
        assetId: "ckb", assetAmount: payeeAmount, kind: "instant", expiresAt: new Date(Date.now() + 3_600_000), platformFee: fee, idempotencyKey: `membership:${m.id}:${slot.id}`,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      // Approving again resumes a member who had stopped.
      await tx.update(memberships).set({ renewalRequestId: req.id, status: "active" }).where(eq(memberships.id, m.id));
      return { req };
    });
    if (out === null) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before you can join`);
    if (!isConnected(creatorPocket)) {
      await gateway.evictTenant(creatorPocket.tenantId).then(() => payments.markEvicted(creatorPocket.id)).catch((e: unknown) => log.error("evict_failed", { error: String(e) }));
    }
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: price.toString() });
  } catch (e) {
    if (e instanceof HubError) { log.error("membership_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
