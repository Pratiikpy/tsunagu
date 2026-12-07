import { eq } from "drizzle-orm";
import { paymentRequests, splitPayouts, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { assetOf } from "@tsunagu/core";
import { AssetUnavailableError, ChargeLimitError, createInstantCharge, PayeeBusyError, ReceiveLimitError, receivingPocket, sleepIfAway } from "@/lib/charge";
import { db, jsonError, log, requireUser } from "@/lib/server";

/**
 * Start sending one share (LLD §6.6): a payment request issued for the collaborator, paid from the
 * owner's pocket. Every payment crosses the hub, which takes its 1% routing fee, so the owner sends
 * exactly the share and the collaborator receives it less that fee (ADR-21). A share in flight is
 * returned as is.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such share");
  const [row] = await db.select({ p: splitPayouts, owner: paymentRequests.payeeUserId, asset: paymentRequests.assetId }).from(splitPayouts)
    .innerJoin(paymentRequests, eq(splitPayouts.sourceRequestId, paymentRequests.id)).where(eq(splitPayouts.id, id));
  if (!row || row.owner !== user.id) return jsonError(404, "No such share");
  if (row.p.status !== "pending") return jsonError(409, "This share is already sent");
  const recipientPocket = await receivingPocket(row.p.recipientUserId);
  const [recipient] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, row.p.recipientUserId));
  if (!recipientPocket?.tokenCiphertext) return jsonError(409, `${recipient?.handle ?? "They"} hasn't set up a pocket yet; the share waits for them`);
  try {
    const out = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(splitPayouts).where(eq(splitPayouts.id, id)).for("update");
      if (!locked || locked.status !== "pending") return { refuse: "This share is already sent" } as const;
      if (locked.paymentRequestId) {
        const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, locked.paymentRequestId));
        // Already paid and on its way (waiting for the collaborator, or held): never charge again,
        // whatever the invoice's expiry says. An unpaid one is reused while it can still be paid.
        if (prev && (prev.status === "waiting" || prev.status === "held")) return { req: prev };
        if (prev && prev.status === "open" && prev.expiresAt > new Date()) return { req: prev };
      }
      const req = await createInstantCharge(tx, {
        payeeUserId: row.p.recipientUserId, payeePocket: recipientPocket, payerUserId: user.id, blockId: null, purpose: "split_payout", price: locked.assetAmount,
        description: "Split share", idempotencyKey: `split:${id}:${crypto.randomUUID()}`,
        // A share is paid in what the sale was paid in.
        asset: assetOf(row.asset),
      });
      if (!req) return { refuse: `${recipient?.handle ?? "They"} needs to open Tsunagu before their share can be sent` } as const;
      await tx.update(splitPayouts).set({ paymentRequestId: req.id, paymentHash: req.paymentHash, attempts: locked.attempts + 1 }).where(eq(splitPayouts.id, id));
      return { req };
    });
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This share can't be sent now");
    await sleepIfAway(recipientPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString(), payAsset: out.req.assetId });
  } catch (e) {
    if (e instanceof ChargeLimitError) return jsonError(429, e.message);
    if (e instanceof ReceiveLimitError || e instanceof AssetUnavailableError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof HubError) { log.error("split_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Try again."); }
    throw e;
  }
}
