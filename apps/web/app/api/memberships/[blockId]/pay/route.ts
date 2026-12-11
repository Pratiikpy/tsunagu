import { and, eq } from "drizzle-orm";
import { isFinal, RENEW_OPENS_MS } from "@tsunagu/core";
import { memberships, paymentRequests, users } from "@tsunagu/db";
import { subjectOf } from "@tsunagu/payments";
import { membershipBlock, memberView } from "@/lib/memberships";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, receivingPocket, retireLapsedAttempt, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { db, jsonError, requireUser } from "@/lib/server";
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
  const description = `${block.title} (one month)`;
  try {
    const out = await retryOnRetiredSlot(async () => {
      // An earlier attempt past its time is settled with the hub first, outside the lock (audit 05, P1-3).
      const [existing] = await db.select({ requestId: memberships.renewalRequestId }).from(memberships)
        .where(and(eq(memberships.blockId, block.id), eq(memberships.memberUserId, user.id)));
      await retireLapsedAttempt(existing?.requestId);
      const context = await chargeContext(creatorPocket, block.asset);
      const recorded = await db.transaction(async (tx) => {
        const [m] = await tx.insert(memberships).values({ blockId: block.id, memberUserId: user.id })
          .onConflictDoUpdate({ target: [memberships.blockId, memberships.memberUserId], set: { updatedAt: new Date() } }).returning();
        if (!m) throw new Error("membership upsert returned nothing");
        const [locked] = await tx.select().from(memberships).where(eq(memberships.id, m.id)).for("update");
        if (locked?.renewalRequestId) {
          const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, locked.renewalRequestId));
          if (prev && !isFinal(prev.status)) {
            if (prev.status !== "open" || prev.expiresAt > new Date()) return { req: prev };
            return { refuse: "Your last payment for this club is still on its way. Wait for it to land or come back." } as const;
          }
        }
        const req = await createInstantCharge(tx, {
          payeeUserId: block.userId, payeePocket: creatorPocket, payerUserId: user.id, blockId: block.id, purpose: "membership", price,
          idempotencyKey: `membership:${m.id}:${crypto.randomUUID()}`, asset: block.asset, subject: subjectOf("membership", m.id), context,
        });
        if (!req) return null;
        // Approving again resumes a member who had stopped.
        await tx.update(memberships).set({ renewalRequestId: req.id, status: "active" }).where(eq(memberships.id, m.id));
        return { req };
      });
      if (recorded === null || "refuse" in recorded) return recorded;
      return { req: await ensureInvoice(recorded.req, description) };
    });
    if (out === null) return jsonError(409, `${creator?.name || creator?.handle} needs to open Tsunagu before you can join`);
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This club can't be paid now");
    await sleepIfAway(creatorPocket);
    // The price and asset of the request being paid: a reused one keeps what it was made for, even if
    // the club's price or the exchange rate moved since.
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: (out.req.assetAmount + out.req.platformFee).toString(), payAsset: out.req.assetId });
  } catch (e) {
    const answer = chargeErrorResponse(e, "membership_hub_error");
    if (answer) return answer;
    throw e;
  }
}
