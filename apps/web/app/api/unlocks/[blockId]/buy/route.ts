import { and, eq } from "drizzle-orm";
import { paymentRequests, users } from "@tsunagu/db";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, liveOrPaid, lockPurchase, receivingPocket, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { db, jsonError, requireUser } from "@/lib/server";
import { paidUnlock, unlockBlock } from "@/lib/unlocks";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";

/**
 * Start buying an unlock. The payment uses one of the creator's pooled hashes that already carries
 * this file's sealed key, so the secret the fan learns on paying is exactly what opens it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const idem = request.headers.get("idempotency-key");
  if (!idem || idem.length > 100) return jsonError(400, "Missing Idempotency-Key");
  const [already] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
  if (already) {
    try {
      const issued = await ensureInvoice(already, "Unlock");
      return Response.json({ id: issued.id, invoice: issued.invoiceAddress, paymentHash: issued.paymentHash, price: (issued.assetAmount + issued.platformFee).toString(), payAsset: issued.assetId });
    } catch (e) {
      const answer = chargeErrorResponse(e, "unlock_hub_error");
      if (answer) return answer;
      throw e;
    }
  }

  const block = await unlockBlock((await params).blockId);
  if (!block || block.status !== "live" || !block.config.assetId) return jsonError(404, "This isn't for sale right now");
  // Already bought: nothing to buy twice (the file opens from the payment that bought it).
  if (await paidUnlock(user.id, block.id)) return jsonError(409, "You already have this. Open it from the page");
  if (block.userId === user.id) return jsonError(400, "You can't buy your own unlock");
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await receivingPocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  let config;
  try { config = await priced(block); } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    throw e;
  }
  const price = config.price;
  const assetId = block.config.assetId;
  const description = `${block.title} (unlock)`;
  try {
    const out = await retryOnRetiredSlot(async () => {
      const context = await chargeContext(creatorPocket, block.asset);
      const recorded = await db.transaction(async (tx) => {
        // One buyer, one unlock: a second buy sent at the same moment waits here, then sees the first.
        await lockPurchase(tx, user.id, `unlock:${block.id}`);
        const [prior] = await tx.select().from(paymentRequests)
          .where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.blockId, block.id), eq(paymentRequests.purpose, "unlock"), liveOrPaid()));
        if (prior?.status === "open") return { req: prior }; // Still payable: pay that one, not a second.
        if (prior) return { refuse: prior.status === "paid" ? "You already have this. Open it from the page" : "Your payment for this is on its way" } as const;
        const req = await createInstantCharge(tx, {
          payeeUserId: block.userId, payeePocket: creatorPocket, payerUserId: user.id, blockId: block.id, purpose: "unlock", price,
          idempotencyKey: idem, requireWrapFor: assetId, asset: block.asset, context,
        });
        return { req };
      });
      if ("refuse" in recorded || !recorded.req) return recorded;
      return { req: await ensureInvoice(recorded.req, description) };
    });
    if ("refuse" in out) return jsonError(409, out.refuse ?? "You already have this");
    const created = out.req;
    if (!created) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before this can be unlocked`);
    await sleepIfAway(creatorPocket);
    return Response.json({ id: created.id, invoice: created.invoiceAddress, paymentHash: created.paymentHash, price: (created.assetAmount + created.platformFee).toString(), payAsset: created.assetId });
  } catch (e) {
    const answer = chargeErrorResponse(e, "unlock_hub_error");
    if (answer) return answer;
    throw e;
  }
}
