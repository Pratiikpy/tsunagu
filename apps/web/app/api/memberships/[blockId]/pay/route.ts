import { eq } from "drizzle-orm";
import { RENEW_OPENS_MS } from "@tsunagu/core";
import { memberships, paymentRequests, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { membershipBlock, memberView } from "@/lib/memberships";
import { PayeeBusyError, ChargeLimitError, createInstantCharge, receivingPocket, sleepIfAway , ReceiveLimitError} from "@/lib/charge";
import { db, jsonError, log, requireUser } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";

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
  // Stopped with time left: that month is already paid. Keeping the membership charges nothing
  // now (POST …/resume); the next month is approved when renewal opens (QA area C, finding 8).
  if (now.state === "cancelled") {
    return jsonError(409, `You've already paid until ${now.periodEnd?.slice(0, 10)}. Choose "Keep my membership" to resume renewing; nothing is charged now.`);
  }
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, block.userId));
  const creatorPocket = await receivingPocket(block.userId);
  if (!creatorPocket?.tokenCiphertext) return jsonError(409, `${creator?.name || creator?.handle} hasn't set up their pocket yet`);
  let config;
  try { config = await priced(block); } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    throw e;
  }
  const price = config.price;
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
      const req = await createInstantCharge(tx, {
        payeeUserId: block.userId, payeePocket: creatorPocket, payerUserId: user.id, blockId: block.id, purpose: "membership", price,
        description: `${block.title} (one month)`, idempotencyKey: `membership:${m.id}:${crypto.randomUUID()}`, asset: block.asset,
      });
      if (!req) return null;
      // Approving again resumes a member who had stopped.
      await tx.update(memberships).set({ renewalRequestId: req.id, status: "active" }).where(eq(memberships.id, m.id));
      return { req };
    });
    if (out === null) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before you can join`);
    await sleepIfAway(creatorPocket);
    // The price and asset of the request being paid: a reused one keeps what it was made for, even if
    // the club's price or the exchange rate moved since.
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString(), payAsset: out.req.assetId });
  } catch (e) {
    if (e instanceof ChargeLimitError) return jsonError(429, e.message);
    if (e instanceof ReceiveLimitError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof HubError) { log.error("membership_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
