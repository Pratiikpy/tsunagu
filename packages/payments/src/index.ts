/**
 * Payment bookkeeping shared by the web app and the worker: which pocket is whose, whether it is
 * connected, reconciling payment requests against the hub (LLD §3), and putting idle pockets'
 * hub runtimes to sleep so the hub's active-tenant limit is never reached.
 */
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { cchPayerStatus, isFinal, nextCampaignState, nextPaymentRequestState, nextPeriodEnd, splitAmounts, type CampaignState, type HubObservation, type PaymentRequestState } from "@tsunagu/core";
import { auditLog, campaignParticipants, campaigns, invoices, memberships, paymentRequests, pockets, receipts, splitPayouts, splitRules, tipPrivacy, users, type schema } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import type { TokenCipher } from "./tokens.js";
import { onRefundMove } from "./refunds.js";

export * from "./tokens.js";
export * from "./charge.js";

type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type RequestRow = typeof paymentRequests.$inferSelect;

/** Pockets seen within this window count as connected: no T-16 eviction for them. */
/**
 * A pocket counts as connected (able to sign an incoming payment now) only if it was seen in the
 * last 25 seconds. An open pocket calls the hub every few seconds and is recorded at most every 10,
 * so 25 s keeps an open pocket connected while a closed one is treated as away quickly. At 60 s a
 * creator who had just closed the app still counted as present, the hub sent the payment straight
 * to her sleeping device, and it waited in flight instead of being held for her (dev chain run).
 */
export const CONNECTED_MS = 25_000;
/** A pocket unseen for this long has its hub runtime put to sleep. It wakes on its next call. */
export const IDLE_EVICT_MS = 10 * 60_000;
/**
 * How often the reconciler may read an away payer's side of a payment. Each read wakes the payer's
 * sleeping hub runtime (QA area F, finding 9), and an away payer's side rarely changes: the money
 * lands when the payee takes it (read on the payee's side while she is connected, or from the hub's
 * delivery record), and the payer's own pocket reports its payments when it opens.
 */
export const AWAY_PAYER_READ_MS = 15 * 60_000;
/** Open requests older than this are left to the hourly sweep instead of the 30-second loop. */
const RECENT_MS = 24 * 60 * 60_000;
const OPEN_STATES: PaymentRequestState[] = ["open", "waiting", "held"];

/** How stale an order a screen reads often may be before the hub is read again (audit 05, P2-11). */
export const VIEW_RECONCILE_MS = 15_000;

/** How many requests the reconciler reads from the hub at once. */
const RECONCILE_CONCURRENCY = 4;

/**
 * How long the reconciler waits before reading a request again when nothing changed: a tenth of its
 * age, between 30 seconds and an hour. A fresh payment is followed closely; an old abandoned one
 * costs a hub read an hour at most (audit 05, P2-2).
 */
export function reconcileBackoffMs(ageMs: number): number {
  return Math.min(60 * 60_000, Math.max(30_000, Math.floor(ageMs / 10)));
}

/** Run `work` over `items`, at most `limit` at a time. */
async function inParallel<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await work(item);
    }
  });
  await Promise.all(lanes);
}

/** What a payment attempt pays for (payment_requests.subject). */
export interface Subject { kind: "invoice" | "membership" | "split_payout"; id: string }

export function parseSubject(raw: string | null | undefined): Subject | null {
  const m = /^(invoice|membership|split_payout):([0-9a-f-]{36})$/.exec(raw ?? "");
  return m ? { kind: m[1] as Subject["kind"], id: m[2] as string } : null;
}

export function subjectOf(kind: Subject["kind"], id: string): string {
  return `${kind}:${id}`;
}

/** The hub's `buffer_deadline` (ms since the epoch, hex or number) as a date, or null when absent or not a time. */
export function hubDeadline(raw: string | number | undefined): Date | null {
  if (raw === undefined) return null;
  try {
    const ms = Number(BigInt(raw));
    return Number.isFinite(ms) && ms > 0 ? new Date(ms) : null;
  } catch {
    return null;
  }
}

/**
 * Presence is written and judged on the database's clock (audit 05, P3-7): `last_seen_at` is set with
 * the database's `now()`, and each process keeps its offset from the database so "seen in the last
 * 25 s" means the same on a web host and a worker host whose clocks differ.
 */
let dbClockOffsetMs = 0;
let dbClockSyncedAt = 0;
const DB_CLOCK_SYNC_MS = 60_000;

/** Now, on the database's clock, as this process best knows it. */
export function dbNow(): number {
  return Date.now() + dbClockOffsetMs;
}

/** Measure this process's offset from the database's clock; returns it (ms, database minus local). */
export async function syncDbClock(db: Db): Promise<number> {
  const before = Date.now();
  const r = await db.execute<{ ms: string | number }>(sql`select extract(epoch from clock_timestamp()) * 1000 as ms`);
  const after = Date.now();
  const ms = Number(r.rows[0]?.ms);
  if (Number.isFinite(ms)) {
    dbClockOffsetMs = Math.round(ms - (before + after) / 2);
    dbClockSyncedAt = after;
  }
  return dbClockOffsetMs;
}

/** For tests: pretend this host's clock is off from the database's by `ms` (database minus local). */
export function setDbClockOffsetForTest(ms: number): void {
  dbClockOffsetMs = ms;
  dbClockSyncedAt = Date.now();
}

export function isConnected(p: { lastSeenAt: Date | null }, now = dbNow()): boolean {
  return p.lastSeenAt !== null && now - p.lastSeenAt.getTime() < CONNECTED_MS;
}

export type PocketRole = "main" | "helper";

/**
 * Reads the payer's side of a Lightning payment (PLAN 10.1): the Cross-Chain Hub pays the creator's
 * pocket for the fan, so its order is the payer's side of the request. Read from the CCH's order,
 * not its single Fiber attempt: the CCH retries a failed attempt, and only its order's Failed is
 * final (it then cancels the fan's Lightning hold). Null when unknown (or Lightning is off).
 */
export type LightningPayerReader = (paymentHash: string) => Promise<HubObservation["payer"]>;

/**
 * The reader for an operator's CCH node (CCH_RPC_URL, with CCH_RPC_TOKEN when it needs one), or
 * undefined when Lightning is off. Shared by the web app and the worker, which both reconcile.
 */
export function cchLightningPayer(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch = fetch): LightningPayerReader | undefined {
  const read = cchOrderStatusReader(env, fetchImpl);
  return read ? async (paymentHash) => cchPayerStatus(await read(paymentHash)) : undefined;
}

/** A CCH order's raw status (Pending, IncomingAccepted, …, Success, Failed), or null when the bridge has none. */
export type CchOrderStatusReader = (paymentHash: string) => Promise<string | null>;

/** The reader for the operator's CCH node (CCH_RPC_URL, CCH_RPC_TOKEN), or undefined when Lightning is off. */
export function cchOrderStatusReader(env: NodeJS.ProcessEnv, fetchImpl: typeof fetch = fetch): CchOrderStatusReader | undefined {
  const url = env.CCH_RPC_URL?.trim();
  if (!url) return undefined;
  const token = env.CCH_RPC_TOKEN?.trim();
  return async (paymentHash) => {
    const res = await fetchImpl(url, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "get_cch_order", params: [{ payment_hash: paymentHash }] }),
    });
    const body = (await res.json().catch(() => null)) as { result?: { status?: string } } | null;
    return typeof body?.result?.status === "string" ? body.result.status : null;
  };
}

/**
 * The routing fee in the payer's own record of a payment (`get_payment`'s `fee`, a u128 the hub sends
 * as hex), from a move's evidence; null when there is none or it can't be read.
 */
export function routingFeeFrom(evidence: Record<string, unknown>): bigint | null {
  const raw = (evidence.payment as { fee?: unknown } | null | undefined)?.fee;
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  try {
    const fee = BigInt(raw);
    return fee >= 0n ? fee : null;
  } catch {
    return null;
  }
}

export function createPayments(deps: { db: Db; gateway: Gateway; tokens: TokenCipher; log?: (event: string, detail: Record<string, unknown>) => void; lightningPayer?: LightningPayerReader | undefined }) {
  const { db, gateway, tokens } = deps;
  const log = deps.log ?? (() => undefined);

  /** A user's working pocket of one role: "main" (their phone) or "helper" (an always-on computer). */
  async function activePocket(userId: string, role: PocketRole = "main") {
    await freshClock();
    const [p] = await db.select().from(pockets).where(and(eq(pockets.userId, userId), eq(pockets.status, "active"), eq(pockets.role, role)));
    return p ?? null;
  }

  /** Keep this process's view of the database's clock fresh (at most once a minute; a failure keeps the last offset). */
  async function freshClock(): Promise<void> {
    if (Date.now() - dbClockSyncedAt < DB_CLOCK_SYNC_MS) return;
    dbClockSyncedAt = Date.now();
    await syncDbClock(db).catch((e: unknown) => log("db_clock_sync_failed", { error: String(e) }));
  }

  async function pocketById(id: string) {
    await freshClock();
    const [p] = await db.select().from(pockets).where(eq(pockets.id, id));
    return p ?? null;
  }

  /** Record that one of the user's pockets talked to the hub through us (at most every 10 s). */
  async function touchPocket(userId: string, role: PocketRole = "main"): Promise<void> {
    await db.update(pockets).set({ lastSeenAt: sql`now()`, tenantEvictedAt: null })
      .where(and(eq(pockets.userId, userId), eq(pockets.status, "active"), eq(pockets.role, role),
        sql`(${pockets.lastSeenAt} IS NULL OR ${pockets.lastSeenAt} < now() - interval '10 seconds' OR ${pockets.tenantEvictedAt} IS NOT NULL)`));
  }

  /** When each campaign was last reconciled from the hub here (this process only). */
  const campaignReads = new Map<string, number>();

  /** When each away payer's side of each payment was last read here (this process only), by "pocket:request". */
  const awayPayerReads = new Map<string, number>();

  /** May an away payer's side be read now (at most once per AWAY_PAYER_READ_MS)? Records the read when it may. */
  function mayWakeAwayPayer(key: string, now = Date.now()): boolean {
    const last = awayPayerReads.get(key);
    if (last !== undefined && now - last < AWAY_PAYER_READ_MS) return false;
    awayPayerReads.set(key, now);
    if (awayPayerReads.size > 10_000) for (const [id, at] of awayPayerReads) if (now - at >= AWAY_PAYER_READ_MS) awayPayerReads.delete(id);
    return true;
  }

  /** Put a pocket's runtime back to sleep after a read woke it (the hub refuses while it is busy; the sweep retries then). */
  async function putBackToSleep(p: { id: string; tenantId: string }): Promise<void> {
    try {
      await gateway.evictTenant(p.tenantId);
      await markEvicted(p.id);
    } catch {
      // Busy (a payment in flight) or unreachable: tenant.sweep puts it to sleep on a later run.
    }
  }

  /** Read the hub, move the state machine, and record the evidence (LLD §3 invariant). */
  async function reconcile(requestId: string): Promise<PaymentRequestState | null> {
    const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
    if (!req) return null;
    if (isFinal(req.status)) return req.status;
    // The pocket that receives it: a helper when the sale was routed to one, else the main pocket.
    const payee = req.payeePocketId ? await pocketById(req.payeePocketId) : await activePocket(req.payeeUserId);
    const payerPocket = req.payerUserId ? await activePocket(req.payerUserId) : null;
    if (!payee?.tokenCiphertext) return req.status;
    // A tenant read wakes that pocket's sleeping hub runtime. Reading an away payer's side on every
    // pass (each 30 s, for every request of the last day) kept ~35 runtimes waking and being put
    // back to sleep each minute, and a creator who is also a payer was then awake when her own sale
    // came, so it was handed over as "waiting" instead of held (QA area F, finding 9; ADR-50). An
    // away payer is read at most every AWAY_PAYER_READ_MS, and put back to sleep straight after.
    const payerAway = payerPocket !== null && !isConnected(payerPocket);
    const payer = payerPocket?.tokenCiphertext && (!payerAway || mayWakeAwayPayer(`${payerPocket.id}:${req.id}`)) ? payerPocket : null;
    // Read the payee's invoice only while she is connected: a tenant call wakes her sleeping hub
    // runtime, and the hub would then hand the payment over instead of holding it (T-16).
    const invoice = isConnected(payee)
      ? ((await gateway.tenant("get_invoice", [{ payment_hash: req.paymentHash }], tokens.decrypt(payee.tokenCiphertext)).catch(() => null)) as { status?: HubObservation["invoice"] } | null)
      : null;
    // A Lightning payment has no Tsunagu payer: the CCH node is the Fiber payer, and it is read instead.
    const lightning = !req.payerUserId && req.hashAlgorithm === "sha256" && req.kind === "instant" && deps.lightningPayer;
    const payment = payer?.tokenCiphertext
      ? ((await gateway.tenant("get_payment", [{ payment_hash: req.paymentHash }], tokens.decrypt(payer.tokenCiphertext)).catch(() => null)) as { status?: HubObservation["payer"] } | null)
      : lightning ? { status: await deps.lightningPayer?.(req.paymentHash).catch(() => null) ?? undefined }
      : null;
    const delivery = (await gateway.paymentDelivery(req.paymentHash).catch(() => null)) as { status?: string; buffer_deadline?: string | number } | null;
    const deliveryStatus = delivery?.status === "deferred" ? "Deferred" : delivery?.status === "dispatching" ? "Dispatching" : delivery?.status === "in_flight" ? "InFlight"
      : delivery?.status === "failed" ? "Failed" : null;
    const payeeAway = !isConnected(payee);
    // While the hub keeps the payment for an away payee, record when it gives it back (its own
    // buffer deadline, never a guess): the "going back soon" push reads it (packages/notify). Once
    // it was handed to her runtime (in flight) and her pocket is not open, that deadline no longer
    // applies: the payer's money comes back only when the payer's own payment expires, so the
    // payer's pending payment is read for its expiry (QA area C, finding 1).
    const returnsAt = deliveryStatus === "Deferred" || deliveryStatus === "Dispatching" ? hubDeadline(delivery?.buffer_deadline)
      : deliveryStatus === "InFlight" && payeeAway && payer?.tokenCiphertext ? await payerTlcExpiry(tokens.decrypt(payer.tokenCiphertext), req.paymentHash) : null;
    if (payer && payerAway) await putBackToSleep(payer);
    if (returnsAt && req.lockExpiresAt?.getTime() !== returnsAt.getTime()) {
      await db.update(paymentRequests).set({ lockExpiresAt: returnsAt }).where(and(eq(paymentRequests.id, req.id), inArray(paymentRequests.status, ["open", "waiting"])));
    }
    // The hub's own record that it gave up delivering is evidence enough, even with both pockets away.
    if (!invoice?.status && !payment?.status && deliveryStatus !== "Failed") return req.status;
    const obs: HubObservation = { invoice: invoice?.status ?? null, payer: payment?.status ?? null, delivery: deliveryStatus, payeeAway };
    const next = nextPaymentRequestState(req.status, obs);
    if (next === req.status) return next;
    await db.transaction((tx) => moveRequest(tx, req, next, { actor: "reconciler", evidence: { invoice, payment, delivery } }));
    return next;
  }

  /**
   * When the payer's own pending payment of this hash expires, read from the payer's channels (the
   * TLC's `expiry`, ms since the epoch): the latest moment the network gives the money back if the
   * payee never takes it in. Null when the payer's pocket doesn't show it.
   */
  async function payerTlcExpiry(payerToken: string, paymentHash: string): Promise<Date | null> {
    const res = (await gateway.tenant("list_channels", [{}], payerToken).catch(() => null)) as
      { channels?: Array<{ pending_tlcs?: Array<{ payment_hash: string; expiry: string | number }> }> } | null;
    const tlc = res?.channels?.flatMap((c) => c.pending_tlcs ?? []).find((t) => t.payment_hash.toLowerCase() === paymentHash.toLowerCase());
    return tlc ? hubDeadline(tlc.expiry) : null;
  }

  /**
   * An app's call proved paid by its payment's preimage (`GET /api/x/<handle>`), served once. Only
   * the payer can know the preimage, and only once the creator's pocket settled, so the proof is the
   * payer's side reading Success. The move to paid goes through `moveRequest` like every other, so
   * the receipt and any split shares are written with it: marking it paid in the route skipped
   * both, and the reconciler then skipped the request as final (final audit, 7 Dec).
   * `used`: a call was already served for this payment; `unpaid`: no such payment, or our record
   * says it can no longer land.
   */
  async function servePaidCall(requestId: string, paymentHash: string): Promise<"serve" | "used" | "unpaid"> {
    return db.transaction(async (tx) => {
      const [req] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, requestId)).for("update");
      if (!req || req.paymentHash !== paymentHash) return "unpaid";
      if (req.consumedAt) return "used";
      if (nextPaymentRequestState(req.status, { invoice: null, payer: "Success", delivery: null }) !== "paid") return "unpaid";
      await tx.update(paymentRequests).set({ consumedAt: new Date() }).where(eq(paymentRequests.id, req.id));
      if (req.status !== "paid") await moveRequest(tx, req, "paid", { actor: "api", evidence: { proof: "preimage", paymentHash } });
      return "serve";
    });
  }

  /**
   * Move one request to `next`, record why, and do what that move means. Every status change goes
   * through here, so a payment that lands always gets its receipt and split shares, whoever saw it
   * land first. Does nothing if another writer moved the request since `req` was read.
   */
  async function moveRequest(tx: Tx, req: RequestRow, next: PaymentRequestState, why: { actor: string; evidence: Record<string, unknown> }): Promise<void> {
    const committed = next === "held" || next === "paid";
    // The fee the payer really paid, from their own record of the payment, replaces the estimate made
    // when the request was created (audit 05, P3-4): the hub's routing fee need not match it.
    const fee = next === "paid" ? routingFeeFrom(why.evidence) ?? req.platformFee : req.platformFee;
    const updated = await tx.update(paymentRequests).set({ status: next, nextCheckAt: null, ...(committed && !req.heldAt ? { heldAt: new Date() } : {}), ...(fee !== req.platformFee ? { platformFee: fee } : {}) })
      .where(and(eq(paymentRequests.id, req.id), eq(paymentRequests.status, req.status))).returning({ id: paymentRequests.id });
    if (!updated.length) return; // another reader already moved it
    await tx.insert(auditLog).values({ actor: why.actor, action: "payment_status", subject: `payment_request:${req.id}`,
      before: { status: req.status }, after: { status: next }, hubEvidence: why.evidence });
    // A share's own payment: it lands, or, once it can no longer land (failed, returned, expired),
    // the share waits to be sent again (LLD §6.6). While it is on its way (waiting for an away
    // collaborator, or held) the share stays tied to it: releasing it then let the owner's pocket
    // pay the same share again every half minute (final audit, 7 Dec).
    if (req.purpose === "split_payout" && !req.subject) {
      // A share started before attempts named their subject: it follows its pointer, as before.
      if (next === "paid") {
        await tx.update(splitPayouts).set({ status: "paid" })
          .where(and(eq(splitPayouts.paymentRequestId, req.id), eq(splitPayouts.status, "pending")));
      } else if (isFinal(next)) {
        await tx.update(splitPayouts).set({ status: "pending", paymentRequestId: null, paymentHash: null })
          .where(and(eq(splitPayouts.paymentRequestId, req.id), eq(splitPayouts.status, "pending")));
      }
    }
    const paidAt = new Date();
    if (req.subject) await applyToSubject(tx, req, next, paidAt);
    // A creator's refund: its landing marks the sale refunded (ADR-190).
    await onRefundMove(tx, req, next);
    if (next !== "paid") return;
    // A sale on a block with a split: record each collaborator's share of what reached the owner.
    if (req.blockId && req.purpose !== "split_payout" && req.purpose !== "refund") {
      const [rule] = await tx.select({ recipients: splitRules.recipients }).from(splitRules).where(eq(splitRules.blockId, req.blockId));
      if (rule?.recipients.length) {
        const shares = rule.recipients.map((r) => ({ userId: r.user_id, basisPoints: r.basis_points }));
        const { payouts } = splitAmounts(req.assetAmount, shares);
        const rows = payouts.filter((p) => p.amount > 0n).map((p) => ({ sourceRequestId: req.id, recipientUserId: p.userId, basisPoints: shares.find((x) => x.userId === p.userId)?.basisPoints ?? 0, assetAmount: p.amount }));
        if (rows.length) await tx.insert(splitPayouts).values(rows).onConflictDoNothing();
      }
    }
    const [payeeUser] = await tx.select({ handle: users.handle }).from(users).where(eq(users.id, req.payeeUserId));
    const [payerUser] = req.payerUserId ? await tx.select({ handle: users.handle, displayName: users.displayName }).from(users).where(eq(users.id, req.payerUserId)) : [];
    // A tip sent without a name keeps it off its public receipt too (ADR-195).
    const [hidden] = await tx.select({ anonymous: tipPrivacy.anonymous }).from(tipPrivacy).where(eq(tipPrivacy.paymentRequestId, req.id));
    await tx.insert(receipts).values({
      paymentRequestId: req.id, publicSlug: randomBytes(9).toString("base64url"),
      // The name the payer chose before their link (a fan has no handle, ADR-170).
      payerLabel: hidden?.anonymous ? "Someone" : payerUser?.displayName || payerUser?.handle || "Someone", payeeHandle: payeeUser?.handle ?? "",
      summary: { amount: req.assetAmount.toString(), fee: fee.toString(), asset: req.assetId, purpose: req.purpose, paidAt: paidAt.toISOString() },
    }).onConflictDoNothing();
  }

  /**
   * Apply one payment attempt to what it pays for (payment_requests.subject), in the transaction that
   * moved it, so it happens exactly once whoever saw it move. A paid attempt counts even when the
   * subject now points at a later attempt, or was voided meanwhile: that money was really paid, so
   * it is applied, or recorded for the owner when it paid for something already paid. A final unpaid
   * attempt only releases the subject's pointer, if the pointer is still this attempt.
   */
  async function applyToSubject(tx: Tx, req: RequestRow, next: PaymentRequestState, paidAt: Date): Promise<void> {
    const subject = parseSubject(req.subject);
    if (!subject) return;
    if (next === "paid") {
      const applied = await applyPaid(tx, subject, req, paidAt);
      if (!applied) {
        await tx.insert(auditLog).values({ actor: "reconciler", action: "paid_twice", subject: `${subject.kind}:${subject.id}`,
          before: null, after: { paymentRequestId: req.id, amount: req.assetAmount.toString(), asset: req.assetId }, hubEvidence: null });
        log("subject_paid_twice", { subject: req.subject, requestId: req.id });
      }
      return;
    }
    if (!isFinal(next)) return;
    if (subject.kind === "invoice") {
      await tx.update(invoices).set({ paymentRequestId: null }).where(and(eq(invoices.id, subject.id), eq(invoices.paymentRequestId, req.id)));
    } else if (subject.kind === "membership") {
      await tx.update(memberships).set({ renewalRequestId: null }).where(and(eq(memberships.id, subject.id), eq(memberships.renewalRequestId, req.id)));
    } else {
      await tx.update(splitPayouts).set({ paymentRequestId: null, paymentHash: null })
        .where(and(eq(splitPayouts.id, subject.id), eq(splitPayouts.paymentRequestId, req.id), eq(splitPayouts.status, "pending")));
    }
  }

  /** Apply a landed payment to its subject; false when the subject was already paid by another attempt. */
  async function applyPaid(tx: Tx, subject: Subject, req: RequestRow, paidAt: Date): Promise<boolean> {
    if (subject.kind === "invoice") {
      // A bill paid after it was voided is still paid: the issuer has the money (audit 05, P1-5).
      const done = await tx.update(invoices).set({ status: "paid", paidAt, payerUserId: req.payerUserId, paymentRequestId: req.id })
        .where(and(eq(invoices.id, subject.id), inArray(invoices.status, ["open", "void"]))).returning({ id: invoices.id });
      return done.length > 0;
    }
    if (subject.kind === "membership") {
      // The month is added from when it was paid (the receipt's time), as the keepsake replays it.
      const [m] = await tx.select().from(memberships).where(eq(memberships.id, subject.id)).for("update");
      if (!m) return false;
      const end = nextPeriodEnd(m.currentPeriodEnd?.getTime() ?? null, paidAt.getTime());
      await tx.update(memberships).set({
        currentPeriodEnd: new Date(end), monthsPaid: m.monthsPaid + 1, status: "active",
        ...(m.renewalRequestId === req.id ? { renewalRequestId: null } : {}),
      }).where(eq(memberships.id, m.id));
      return true;
    }
    const done = await tx.update(splitPayouts).set({ status: "paid", paymentRequestId: req.id, paymentHash: req.paymentHash })
      .where(and(eq(splitPayouts.id, subject.id), eq(splitPayouts.status, "pending"))).returning({ id: splitPayouts.id });
    return done.length > 0;
  }

  /** Worker job `request.reconcile`: every open request, recent ones each run, all of them when `all`. */
  async function reconcileOpen(opts: { all: boolean; limit?: number }): Promise<{ checked: number; moved: number }> {
    const now = new Date();
    const since = new Date(now.getTime() - RECENT_MS);
    // Due requests only, the least recently checked first, so a pass never rereads the same rows
    // while others wait (audit 05, P2-2). Each check that changes nothing pushes the next one back.
    const rows = await db.select({ id: paymentRequests.id, status: paymentRequests.status, createdAt: paymentRequests.createdAt }).from(paymentRequests)
      .where(and(inArray(paymentRequests.status, OPEN_STATES), opts.all ? undefined : sql`${paymentRequests.updatedAt} > ${since}`,
        or(isNull(paymentRequests.nextCheckAt), lte(paymentRequests.nextCheckAt, now))))
      .orderBy(sql`${paymentRequests.nextCheckAt} ASC NULLS FIRST`, asc(paymentRequests.updatedAt))
      .limit(opts.limit ?? 500);
    let moved = 0;
    await inParallel(rows, RECONCILE_CONCURRENCY, async (r) => {
      const next = await reconcile(r.id).catch((e: unknown) => { log("reconcile_failed", { id: r.id, error: String(e) }); return r.status; });
      if (next !== r.status) { moved++; return; }
      await db.update(paymentRequests).set({ nextCheckAt: new Date(Date.now() + reconcileBackoffMs(Date.now() - r.createdAt.getTime())) })
        .where(and(eq(paymentRequests.id, r.id), eq(paymentRequests.status, r.status)));
    });
    return { checked: rows.length, moved };
  }

  /** Worker job `tenant.sweep`: put to sleep the hub runtime of every pocket idle for `idleMs`. */
  /**
   * Put idle pockets' runtimes to sleep. The hub's own list decides what is awake: any read with a
   * pocket's token wakes its runtime again (reconciling a payer's payment does), so a flag we set
   * at the last eviction says nothing about now. A runtime is idle when its pocket has not been
   * seen within `idleMs`, or when no pocket owns it (a setup that never finished).
   */
  async function sweepIdleTenants(idleMs = IDLE_EVICT_MS): Promise<{ evicted: number; busy: number; failed: number }> {
    const cutoff = new Date(Date.now() - idleMs);
    const awake = (await gateway.listTenants()).tenants.filter((t) => t.runtime_status === "active").map((t) => t.tenant_id);
    if (awake.length === 0) return { evicted: 0, busy: 0, failed: 0 };
    const owned = await db.select({ id: pockets.id, tenantId: pockets.tenantId, lastSeenAt: pockets.lastSeenAt }).from(pockets).where(inArray(pockets.tenantId, awake));
    const byTenant = new Map(owned.map((p) => [p.tenantId, p]));
    let evicted = 0, busy = 0, failed = 0;
    for (const tenantId of awake) {
      const p = byTenant.get(tenantId);
      if (p?.lastSeenAt && p.lastSeenAt >= cutoff) continue;
      try {
        await gateway.evictTenant(tenantId);
        // Only mark it if it is still idle: a pocket that just connected keeps its runtime.
        if (p) {
          await db.update(pockets).set({ tenantEvictedAt: new Date() })
            .where(and(eq(pockets.id, p.id), or(isNull(pockets.lastSeenAt), lt(pockets.lastSeenAt, cutoff))));
        }
        evicted++;
      } catch (e) {
        // The hub refuses while the runtime still has work in flight (a busy runtime, or a payment
        // it is still delivering); that is normal, so try again next run.
        if (/runtime is busy|unfinished hosted payment deliver/.test(String(e))) { busy++; continue; }
        failed++;
        log("evict_failed", { tenant: tenantId, error: String(e) });
      }
    }
    return { evicted, busy, failed };
  }

  /** Record that the payee's runtime was put to sleep outside the sweep (T-16 eviction). */
  async function markEvicted(pocketId: string): Promise<void> {
    await db.update(pockets).set({ tenantEvictedAt: new Date() }).where(eq(pockets.id, pocketId));
  }

  /**
   * Group order (LLD §5.2): reconcile every participant's payment from the hub, mirror each into
   * the participant row, then move the campaign by the facts. Returns the new state.
   */
  async function reconcileCampaign(campaignId: string, now = Date.now(), opts: { maxAgeMs?: number } = {}): Promise<CampaignState | null> {
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    if (!c) return null;
    // A screen that reads the order often (a dashboard, a poll) skips the hub reads when this process
    // reconciled it that recently (audit 05, P2-11). Money decisions (confirm, close, settle) pass no
    // maxAgeMs, so they always read the hub.
    const last = campaignReads.get(campaignId);
    if (opts.maxAgeMs !== undefined && last !== undefined && Date.now() - last < opts.maxAgeMs) return c.status;
    campaignReads.set(campaignId, Date.now());
    if (campaignReads.size > 10_000) for (const [id, at] of campaignReads) if (Date.now() - at > 10 * 60_000) campaignReads.delete(id);
    const rows = await db.select({ pid: campaignParticipants.id, pstatus: campaignParticipants.status, rid: paymentRequests.id, rstatus: paymentRequests.status, blamed: campaignParticipants.blame, units: campaignParticipants.quantity, gross: sql<string>`${paymentRequests.assetAmount} + ${paymentRequests.platformFee}` })
      .from(campaignParticipants).innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
      .where(eq(campaignParticipants.campaignId, campaignId));
    const states: PaymentRequestState[] = [];
    const mirrors: Array<{ pid: string; from: typeof rows[number]["pstatus"]; to: typeof rows[number]["pstatus"] }> = [];
    for (const r of rows) {
      const next = isFinal(r.rstatus) ? r.rstatus : ((await reconcile(r.rid).catch(() => r.rstatus)) ?? r.rstatus);
      states.push(next);
      const p = next === "held" ? "held" : next === "paid" ? "paid" : next === "refunded" || next === "expired" ? "refunded" : next === "failed" ? "failed" : "joining";
      if (p !== r.pstatus) mirrors.push({ pid: r.pid, from: r.pstatus, to: p });
    }
    // Whose money was ever committed to this order, read after reconciling (the move to held or
    // paid stamps it). A join that never got that far (its payment failed, or it waited for an away
    // creator and went back) was never part of the order, whatever happens to it later: counting it
    // left an order "partial" forever after a fan simply joined again (final audit, 7 Dec).
    const committed = new Set(rows.length ? (await db.select({ id: paymentRequests.id }).from(paymentRequests)
      .where(and(inArray(paymentRequests.id, rows.map((r) => r.rid)), or(isNotNull(paymentRequests.heldAt), inArray(paymentRequests.status, ["held", "paid"]))))).map((r) => r.id) : []);
    // Counted in units, not people: one joiner may hold several places (ADR-192).
    const count = (s: PaymentRequestState) => rows.reduce((n, r, i) => (states[i] === s ? n + r.units : n), 0);
    // The facts as one state reads them: settling counts what was taken as well as what is held.
    const factsFor = (status: CampaignState) => {
      const settling = status === "settling" || status === "partial";
      // Holds that could not be taken at settlement: money that was held, then not taken: a pledge
      // that did not open (its blame proof), or, once the order is settling, a hold that ended returned
      // (the proof may land a moment later). They count toward what was held, so the order reads partial.
      const failedToSettle = rows.filter((r, i) => committed.has(r.rid) && (r.blamed !== null || (settling && (states[i] === "refunded" || states[i] === "failed" || states[i] === "expired")))).reduce((n, r) => n + r.units, 0);
      // A goal fills on the amount supporters hold (what they pay, fee included), not on people.
      const heldAmount = rows.reduce((sum, r, i) => (states[i] === "held" || (settling && states[i] === "paid") ? sum + BigInt(r.gross) : sum), 0n);
      return {
        ...(c.kind === "goal" && c.targetAmount !== null ? { heldAmount, targetAmount: c.targetAmount } : {}),
        heldCount: settling ? count("held") + count("paid") + failedToSettle : count("held"),
        // A question is a one-person hold; it is "filled" once that one payment is held.
        targetCount: c.targetCount ?? (c.kind === "ask" ? 1 : Number.MAX_SAFE_INTEGER),
        deadlinePassed: now >= c.deadlineAt.getTime(),
        creatorConfirmed: c.confirmedAt !== null,
        // Closed before its deadline by the creator: an order closed early, or a request declined.
        closedEarly: c.closedReason !== null && c.closedReason !== "deadline",
        holdsPaid: count("paid"),
        holdsSettling: count("held"),
        holdsFailedToSettle: failedToSettle,
        holdsReturned: rows.filter((r, i) => committed.has(r.rid) && (states[i] === "refunded" || states[i] === "failed" || states[i] === "expired")).length,
        holdsOpen: count("held") + count("waiting") + count("open"),
      };
    };
    // Every move the facts allow, in one reconcile: an order closed with nobody in it goes from open
    // through closing to refunded at once, so the page refreshed after closing shows where it ended.
    let next = c.status;
    for (let step = 0; step < 4; step++) {
      const after = nextCampaignState(next, factsFor(next));
      if (after === next) break;
      next = after;
    }
    // The participants' mirrors, the order's move and its audit row land together, and the audit row
    // only when the move actually happened (audit 05, P2-17): another reader may have moved it first.
    if (!mirrors.length && next === c.status) return next;
    return db.transaction(async (tx) => {
      for (const m of mirrors) {
        await tx.update(campaignParticipants).set({ status: m.to }).where(and(eq(campaignParticipants.id, m.pid), eq(campaignParticipants.status, m.from)));
      }
      if (next === c.status) return next;
      const moved = await tx.update(campaigns).set({ status: next }).where(and(eq(campaigns.id, c.id), eq(campaigns.status, c.status))).returning({ id: campaigns.id });
      if (!moved.length) return (await tx.select({ s: campaigns.status }).from(campaigns).where(eq(campaigns.id, c.id)))[0]?.s ?? c.status;
      await tx.insert(auditLog).values({ actor: "reconciler", action: "campaign_status", subject: `campaign:${c.id}`, before: { status: c.status }, after: { status: next }, hubEvidence: { states } });
      return next;
    });
  }

  /**
   * The creator confirms a filled order (audit 05, P1-4). The order is moved to `settling` by one
   * conditional update, decided by the database's own clock, before any signature exists: only a
   * `filled` order still before its deadline and not closed can move, so a confirm that races the
   * deadline (the worker moving it to `closing`) either wins entirely or is refused, and the oracle
   * never signs for an order that is closing. "already": it was confirmed before (the signature,
   * if made, is returned again); "refused": it is not filled any more.
   */
  async function beginSettlement(campaignId: string): Promise<{ outcome: "started" | "already" | "refused"; confirmedAt: Date | null }> {
    const [started] = await db.update(campaigns).set({ status: "settling", confirmedAt: new Date() })
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.status, "filled"), isNull(campaigns.closedReason), sql`${campaigns.deadlineAt} > now()`))
      .returning({ confirmedAt: campaigns.confirmedAt });
    if (started) {
      await db.insert(auditLog).values({ actor: "creator", action: "campaign_status", subject: `campaign:${campaignId}`, before: { status: "filled" }, after: { status: "settling" }, hubEvidence: null });
      return { outcome: "started", confirmedAt: started.confirmedAt };
    }
    const [c] = await db.select({ status: campaigns.status, confirmedAt: campaigns.confirmedAt }).from(campaigns).where(eq(campaigns.id, campaignId));
    if (c && c.confirmedAt && (c.status === "settling" || c.status === "partial" || c.status === "complete")) return { outcome: "already", confirmedAt: c.confirmedAt };
    return { outcome: "refused", confirmedAt: null };
  }

  /** Keep the oracle's signature, once, for an order this confirm moved to settling. */
  async function recordAttestation(campaignId: string, attestation: unknown): Promise<unknown> {
    const [kept] = await db.update(campaigns).set({ attestation: attestation as object })
      .where(and(eq(campaigns.id, campaignId), isNull(campaigns.attestation), inArray(campaigns.status, ["settling", "partial"]))).returning({ attestation: campaigns.attestation });
    if (kept) return kept.attestation;
    return (await db.select({ a: campaigns.attestation }).from(campaigns).where(eq(campaigns.id, campaignId)))[0]?.a ?? null;
  }

  /**
   * The signature could not be made: put the order back to `filled` (if nothing was signed), so its
   * deadline still closes it and its holds go back, instead of it waiting in `settling` for ever.
   */
  async function undoSettlement(campaignId: string, confirmedAt: Date): Promise<void> {
    await db.update(campaigns).set({ status: "filled", confirmedAt: null })
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.status, "settling"), isNull(campaigns.attestation), eq(campaigns.confirmedAt, confirmedAt)));
  }

  /**
   * Worker job `request.expire` (audit 05, P2-1): an unpaid request past its time is closed by the
   * hub's own word, so abandoned checkouts stop piling up in the open states and stop holding an
   * order in `closing`. Its invoice is read (it is gone, Expired, Cancelled, or still Open and then
   * cancelled first, so nothing can land later); a payment still on its way is left alone, and so is
   * any request the hub can't answer for now.
   */
  async function expireLapsed(opts: { marginMs?: number; limit?: number } = {}): Promise<{ checked: number; expired: number }> {
    const cutoff = new Date(Date.now() - (opts.marginMs ?? 5 * 60_000));
    const rows = await db.select().from(paymentRequests)
      .where(and(eq(paymentRequests.status, "open"), lt(paymentRequests.expiresAt, cutoff)))
      .orderBy(asc(paymentRequests.expiresAt)).limit(opts.limit ?? 200);
    let expired = 0;
    for (const req of rows) {
      const outcome = await expireOne(req).catch((e: unknown) => { log("expire_failed", { id: req.id, error: String(e) }); return false; });
      if (outcome) expired++;
    }
    return { checked: rows.length, expired };
  }

  async function expireOne(req: RequestRow): Promise<boolean> {
    const now = (await reconcile(req.id).catch(() => null)) ?? req.status;
    if (now !== "open") return false;
    const [fresh] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, req.id));
    if (!fresh || fresh.status !== "open") return false;
    const expire = (evidence: Record<string, unknown>) => db.transaction((tx) => moveRequest(tx, fresh, "expired", { actor: "reconciler", evidence }));
    // Recorded but its invoice never made: nothing can pay it now (issueInvoice refuses this late).
    if (!fresh.invoiceAddress) { await expire({ invoice: null, reason: "no invoice was made before it expired" }); return true; }
    const payer = fresh.payerUserId ? await activePocket(fresh.payerUserId) : null;
    if (payer?.tokenCiphertext) {
      const payment = (await gateway.tenant("get_payment", [{ payment_hash: fresh.paymentHash }], tokens.decrypt(payer.tokenCiphertext)).catch(() => null)) as { status?: string } | null;
      if (!isConnected(payer)) await putBackToSleep(payer);
      if (payment?.status && payment.status !== "Failed") return false; // still on its way
    }
    const payee = fresh.payeePocketId ? await pocketById(fresh.payeePocketId) : await activePocket(fresh.payeeUserId);
    if (!payee?.tokenCiphertext) return false;
    const token = tokens.decrypt(payee.tokenCiphertext);
    try {
      const invoice = (await gateway.tenant("get_invoice", [{ payment_hash: fresh.paymentHash }], token).catch(() => null)) as { status?: string } | null;
      if (!invoice?.status || invoice.status === "Received" || invoice.status === "Paid") return false; // unread, or landing: the reconciler decides
      if (invoice.status === "Open") await gateway.tenant("cancel_invoice", [{ payment_hash: fresh.paymentHash }], token);
      await expire({ invoice, cancelled: invoice.status === "Open" });
      return true;
    } finally {
      // Reading or cancelling woke an away payee's runtime; put it back to sleep (T-16).
      if (!isConnected(payee)) await putBackToSleep(payee);
    }
  }

  /** Worker job: every campaign that is not finished. */
  async function reconcileCampaigns(): Promise<{ checked: number; moved: number }> {
    const live = await db.select({ id: campaigns.id, status: campaigns.status }).from(campaigns)
      .where(inArray(campaigns.status, ["open", "filled", "settling", "partial", "closing"]));
    let moved = 0;
    // A few orders at a time, as request.reconcile does (audit 05, scale): one slow order's hub reads
    // no longer hold up every other order behind it.
    await inParallel(live, RECONCILE_CONCURRENCY, async (c) => {
      const next = await reconcileCampaign(c.id).catch((e: unknown) => { log("campaign_reconcile_failed", { id: c.id, error: String(e) }); return c.status; });
      if (next !== c.status) moved++;
    });
    return { checked: live.length, moved };
  }

  /**
   * Give up a join whose payment never left the fan's pocket (the pocket failed to pay, or the page
   * closed first), so the fan can join again. Without this the place stayed "joining" until the
   * deadline: the order read 0 while the fan was told "You're already in this order" (7 Dec).
   *
   * Only the fan who made the join may give it up, and only while nothing is on its way: their
   * pocket reports no payment for it, or a failed one, and the creator's invoice has not received
   * it. The creator's invoice is cancelled at the hub first, so a late payment can never be held
   * for a place that no longer exists. Returns the request's state afterwards: "failed" when given
   * up, else what it is (a join that is on its way or held is never touched).
   */
  async function abandonJoin(requestId: string, payerUserId: string): Promise<PaymentRequestState | "not_yours"> {
    const [req] = await db.select({ kind: paymentRequests.kind }).from(paymentRequests).where(eq(paymentRequests.id, requestId));
    if (!req || req.kind !== "hold") return "not_yours";
    return abandonUnpaid(requestId, payerUserId);
  }

  /**
   * Give up any payment request whose money never left the payer's pocket, the same way as a join
   * (abandonJoin): a shop checkout that failed or was walked away from holds a unit of stock until
   * it is given up (QA area C, finding 3). `payerUserId`, when given, must be the request's payer;
   * the server's own sweep of stale checkouts passes none. The creator's invoice is cancelled at the
   * hub first, so a late payment can never land on a unit that went to someone else.
   */
  async function abandonUnpaid(requestId: string, payerUserId?: string): Promise<PaymentRequestState | "not_yours"> {
    const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
    if (!req || !req.payerUserId || (payerUserId !== undefined && req.payerUserId !== payerUserId)) return "not_yours";
    const payerUserIdOf = req.payerUserId;
    const now = (await reconcile(req.id).catch(() => null)) ?? req.status;
    if (now === "failed" || now === "expired" || now === "refunded") {
      // The hub already says it never landed: the place goes with it.
      await db.update(campaignParticipants).set({ status: now === "failed" ? "failed" : "refunded" })
        .where(and(eq(campaignParticipants.paymentRequestId, req.id), eq(campaignParticipants.status, "joining")));
      return now;
    }
    if (now !== "open") return now;
    // Recorded, but its invoice was never made, and its time is up: nothing can ever pay it
    // (issueInvoice refuses to make an invoice this late).
    if (!req.invoiceAddress && req.expiresAt.getTime() <= Date.now()) {
      await db.transaction((tx) => moveRequest(tx, req, "expired", { actor: "reconciler", evidence: { invoice: null, reason: "no invoice was made before it expired" } }));
      return "expired";
    }
    const payer = await activePocket(payerUserIdOf);
    const payment = payer?.tokenCiphertext
      ? ((await gateway.tenant("get_payment", [{ payment_hash: req.paymentHash }], tokens.decrypt(payer.tokenCiphertext)).catch(() => null)) as { status?: string } | null)
      : null;
    if (payment?.status && payment.status !== "Failed") return now; // still on its way, or paid
    const payee = req.payeePocketId ? await pocketById(req.payeePocketId) : await activePocket(req.payeeUserId);
    if (!payee?.tokenCiphertext) return now;
    const token = tokens.decrypt(payee.tokenCiphertext);
    const invoice = (await gateway.tenant("get_invoice", [{ payment_hash: req.paymentHash }], token).catch(() => null)) as { status?: string } | null;
    if (invoice?.status === "Received" || invoice?.status === "Paid") {
      await reconcile(req.id).catch(() => null);
      return (await db.select({ s: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, req.id)))[0]?.s ?? now;
    }
    // Unread, the invoice might still be paid later: keep the request rather than release what it holds.
    if (!invoice?.status) return now;
    if (invoice.status === "Open") {
      try {
        await gateway.tenant("cancel_invoice", [{ payment_hash: req.paymentHash }], token);
      } catch (e) {
        log("join_abandon_cancel_failed", { requestId, error: String(e) });
        return now;
      }
    }
    // Reading the invoice woke an away creator's hub runtime; put it back to sleep (T-16).
    if (!isConnected(payee)) await gateway.evictTenant(payee.tenantId).then(() => markEvicted(payee.id)).catch(() => undefined);
    await db.transaction(async (tx) => {
      await moveRequest(tx, req, "failed", { actor: payerUserId ? "payer" : "reconciler", evidence: { abandoned: true, payment, invoice } });
      await tx.update(campaignParticipants).set({ status: "failed" })
        .where(and(eq(campaignParticipants.paymentRequestId, req.id), eq(campaignParticipants.status, "joining")));
    });
    return (await db.select({ s: paymentRequests.status }).from(paymentRequests).where(eq(paymentRequests.id, req.id)))[0]?.s ?? now;
  }

  return { activePocket, pocketById, touchPocket, reconcile, servePaidCall, reconcileOpen, sweepIdleTenants, markEvicted, reconcileCampaign, reconcileCampaigns, abandonJoin, abandonUnpaid,
    beginSettlement, recordAttestation, undoSettlement, expireLapsed };
}

export type Payments = ReturnType<typeof createPayments>;
