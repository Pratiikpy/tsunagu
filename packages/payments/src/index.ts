/**
 * Payment bookkeeping shared by the web app and the worker: which pocket is whose, whether it is
 * connected, reconciling payment requests against the hub (LLD §3), and putting idle pockets'
 * hub runtimes to sleep so the hub's active-tenant limit is never reached.
 */
import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { isFinal, nextPaymentRequestState, type HubObservation, type PaymentRequestState } from "@tsunagu/core";
import { auditLog, paymentRequests, pockets, receipts, users, type schema } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import type { TokenCipher } from "./tokens.js";

export * from "./tokens.js";

type Db = NodePgDatabase<typeof schema>;

/** Pockets seen within this window count as connected: no T-16 eviction for them. */
export const CONNECTED_MS = 60_000;
/** A pocket unseen for this long has its hub runtime put to sleep. It wakes on its next call. */
export const IDLE_EVICT_MS = 10 * 60_000;
/** Open requests older than this are left to the hourly sweep instead of the 30-second loop. */
const RECENT_MS = 24 * 60 * 60_000;
const OPEN_STATES: PaymentRequestState[] = ["open", "waiting", "held"];

export function isConnected(p: { lastSeenAt: Date | null }, now = Date.now()): boolean {
  return p.lastSeenAt !== null && now - p.lastSeenAt.getTime() < CONNECTED_MS;
}

export function createPayments(deps: { db: Db; gateway: Gateway; tokens: TokenCipher; log?: (event: string, detail: Record<string, unknown>) => void }) {
  const { db, gateway, tokens } = deps;
  const log = deps.log ?? (() => undefined);

  async function activePocket(userId: string) {
    const [p] = await db.select().from(pockets).where(and(eq(pockets.userId, userId), eq(pockets.status, "active"), eq(pockets.role, "main")));
    return p ?? null;
  }

  /** Record that the user's pocket talked to the hub through us (at most every 10 s). */
  async function touchPocket(userId: string): Promise<void> {
    await db.update(pockets).set({ lastSeenAt: new Date(), tenantEvictedAt: null })
      .where(and(eq(pockets.userId, userId), eq(pockets.status, "active"),
        sql`(${pockets.lastSeenAt} IS NULL OR ${pockets.lastSeenAt} < now() - interval '10 seconds' OR ${pockets.tenantEvictedAt} IS NOT NULL)`));
  }

  /** Read the hub, move the state machine, and record the evidence (LLD §3 invariant). */
  async function reconcile(requestId: string): Promise<PaymentRequestState | null> {
    const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
    if (!req) return null;
    if (isFinal(req.status)) return req.status;
    const payee = await activePocket(req.payeeUserId);
    const payer = req.payerUserId ? await activePocket(req.payerUserId) : null;
    if (!payee?.tokenCiphertext) return req.status;
    // Read the payee's invoice only while she is connected: a tenant call wakes her sleeping hub
    // runtime, and the hub would then hand the payment over instead of holding it (T-16).
    const invoice = isConnected(payee)
      ? ((await gateway.tenant("get_invoice", [{ payment_hash: req.paymentHash }], tokens.decrypt(payee.tokenCiphertext)).catch(() => null)) as { status?: HubObservation["invoice"] } | null)
      : null;
    const payment = payer?.tokenCiphertext
      ? ((await gateway.tenant("get_payment", [{ payment_hash: req.paymentHash }], tokens.decrypt(payer.tokenCiphertext)).catch(() => null)) as { status?: HubObservation["payer"] } | null)
      : null;
    const delivery = (await gateway.paymentDelivery(req.paymentHash).catch(() => null)) as { status?: string } | null;
    if (!invoice?.status && !payment?.status) return req.status;
    const deliveryStatus = delivery?.status === "deferred" ? "Deferred" : delivery?.status === "dispatching" ? "Dispatching" : delivery?.status === "in_flight" ? "InFlight" : null;
    const obs: HubObservation = { invoice: invoice?.status ?? null, payer: payment?.status ?? null, delivery: deliveryStatus };
    const next = nextPaymentRequestState(req.status, obs);
    if (next === req.status) return next;
    await db.transaction(async (tx) => {
      const updated = await tx.update(paymentRequests).set({ status: next })
        .where(and(eq(paymentRequests.id, req.id), eq(paymentRequests.status, req.status))).returning({ id: paymentRequests.id });
      if (!updated.length) return; // another reader already moved it
      await tx.insert(auditLog).values({ actor: "reconciler", action: "payment_status", subject: `payment_request:${req.id}`,
        before: { status: req.status }, after: { status: next }, hubEvidence: { invoice, payment, delivery } });
      if (next !== "paid") return;
      const [payeeUser] = await tx.select({ handle: users.handle }).from(users).where(eq(users.id, req.payeeUserId));
      const [payerUser] = req.payerUserId ? await tx.select({ handle: users.handle, displayName: users.displayName }).from(users).where(eq(users.id, req.payerUserId)) : [];
      await tx.insert(receipts).values({
        paymentRequestId: req.id, publicSlug: randomBytes(9).toString("base64url"),
        payerLabel: payerUser?.handle ?? payerUser?.displayName ?? "Someone", payeeHandle: payeeUser?.handle ?? "",
        summary: { amount: req.assetAmount.toString(), fee: req.platformFee.toString(), asset: req.assetId, purpose: req.purpose, paidAt: new Date().toISOString() },
      }).onConflictDoNothing();
    });
    return next;
  }

  /** Worker job `request.reconcile`: every open request, recent ones each run, all of them when `all`. */
  async function reconcileOpen(opts: { all: boolean; limit?: number }): Promise<{ checked: number; moved: number }> {
    const since = new Date(Date.now() - RECENT_MS);
    const rows = await db.select({ id: paymentRequests.id, status: paymentRequests.status }).from(paymentRequests)
      .where(and(inArray(paymentRequests.status, OPEN_STATES), opts.all ? undefined : sql`${paymentRequests.updatedAt} > ${since}`))
      .limit(opts.limit ?? 500);
    let moved = 0;
    for (const r of rows) {
      const next = await reconcile(r.id).catch((e: unknown) => { log("reconcile_failed", { id: r.id, error: String(e) }); return r.status; });
      if (next !== r.status) moved++;
    }
    return { checked: rows.length, moved };
  }

  /** Worker job `tenant.sweep`: put to sleep the hub runtime of every pocket idle for `idleMs`. */
  async function sweepIdleTenants(idleMs = IDLE_EVICT_MS): Promise<{ evicted: number; busy: number; failed: number }> {
    const cutoff = new Date(Date.now() - idleMs);
    const idle = await db.select({ id: pockets.id, tenantId: pockets.tenantId }).from(pockets)
      .where(and(eq(pockets.status, "active"), isNull(pockets.tenantEvictedAt), or(isNull(pockets.lastSeenAt), lt(pockets.lastSeenAt, cutoff))));
    let evicted = 0, busy = 0, failed = 0;
    for (const p of idle) {
      try {
        await gateway.evictTenant(p.tenantId);
        // Only mark it if it is still idle: a pocket that just connected keeps its runtime.
        await db.update(pockets).set({ tenantEvictedAt: new Date() })
          .where(and(eq(pockets.id, p.id), or(isNull(pockets.lastSeenAt), lt(pockets.lastSeenAt, cutoff))));
        evicted++;
      } catch (e) {
        // The hub refuses while the runtime still has work in flight; that is normal, try next run.
        if (/runtime is busy/.test(String(e))) { busy++; continue; }
        failed++;
        log("evict_failed", { tenant: p.tenantId, error: String(e) });
      }
    }
    return { evicted, busy, failed };
  }

  /** Record that the payee's runtime was put to sleep outside the sweep (T-16 eviction). */
  async function markEvicted(pocketId: string): Promise<void> {
    await db.update(pockets).set({ tenantEvictedAt: new Date() }).where(eq(pockets.id, pocketId));
  }

  return { activePocket, touchPocket, reconcile, reconcileOpen, sweepIdleTenants, markEvicted };
}

export type Payments = ReturnType<typeof createPayments>;
