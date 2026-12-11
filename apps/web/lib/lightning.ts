import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, isNull, sql, type SQL, min } from "drizzle-orm";
import {
  cchFanPaid, cchFee, cchOrderProblem, formatAmount, lightningAmountProblem, lightningFanState, lightningFeeAcceptable, satsFor,
  smallestLightningPrice, type AssetId, type CchOrderView, type LightningFanState,
} from "@tsunagu/core";
import { hashPool, lightningOrders, paymentRequests, receipts, users, type pockets } from "@tsunagu/db";
import { isConnected } from "@tsunagu/payments";
import { cchSettings, getCchOrder, receiveBtc, swapPreimage } from "./cch";
import { abandonRecorded, chargeContext, ensureInvoice, PayeeBusyError, reserveRoom, sleepIfAway } from "./charge";
import { CHARGE_RATE_MAX_AGE_MS } from "./local-pricing";
import { currentRates } from "./rates";
import { db, gateway, log, payments, pocketSettings } from "./server";

/**
 * Pay with Bitcoin Lightning (PLAN 10.1), server side. A fan with any Lightning wallet, and no
 * Tsunagu account, pays a creator's pocket through Fiber's Cross-Chain Hub (CCH):
 *
 * 1. The price (in the block's CKB or RUSD) is converted to sats at today's rate.
 * 2. One of the creator's sha256 pool hashes is claimed (her pocket made it and keeps its secret),
 *    her receiving room in wBTC is reserved, and her pocket's Fiber invoice in wBTC is made on it.
 * 3. The CCH turns that invoice into a Lightning invoice for the same hash, plus its fee, which is
 *    checked against the operator's limit before the fan sees it.
 * 4. The fan pays; the CCH pays her pocket in wBTC; her pocket reveals the secret to be paid, and the
 *    CCH settles the fan's Lightning payment with it. Any failure cancels the fan's Lightning hold.
 *
 * The request is an ordinary instant payment request in wBTC (payer: nobody), reconciled with the
 * CCH's order as the payer's side. The fan's page reaches it with an access key it alone holds.
 */

type PocketRow = typeof pockets.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Refused before anything was created: Lightning is off, the creator can't receive it now, or a limit. */
export class LightningUnavailableError extends Error {
  constructor(message: string, public readonly status = 409) { super(message); }
}

/** Unpaid Lightning requests one client address may hold at once (across all creators). */
export const MAX_OPEN_LIGHTNING_PER_CLIENT = 3;
/** Unpaid Lightning requests a creator may have at once: each holds one of her sha256 hashes and some room. */
export const MAX_OPEN_LIGHTNING_PER_CREATOR = 10;

/** The paying client, as a hash of its address (the address itself is not stored). */
export function lightningClientKey(address: string): string {
  return createHash("sha256").update(`tsunagu-lightning:${address}`).digest("hex").slice(0, 32);
}

const keyHash = (key: string) => createHash("sha256").update(key).digest("hex");

/** Is Lightning set up here (the CCH node and wBTC both configured)? */
export function lightningEnabled(): boolean {
  try {
    return Boolean(pocketSettings.wbtc && cchSettings());
  } catch (e) {
    log.error("lightning_settings_invalid", { error: String(e) });
    return false;
  }
}

/** The hub's view of tenants' keys, without waking any runtime (lsp_list_tenants is an operator read). */
const tenantKeys = globalThis as unknown as { tsunaguTenantKeys?: { at: number; keys: Map<string, string> } };
const TENANT_KEYS_MS = 60_000;

async function tenantPubkey(tenantId: string): Promise<string | null> {
  const cached = tenantKeys.tsunaguTenantKeys;
  if (cached && Date.now() - cached.at < TENANT_KEYS_MS && cached.keys.has(tenantId)) return cached.keys.get(tenantId) ?? null;
  const list = (await gateway.listTenants()) as { tenants: Array<{ tenant_id: string; invoice_pubkey?: string }> };
  const keys = new Map(list.tenants.filter((t) => t.invoice_pubkey).map((t) => [t.tenant_id, t.invoice_pubkey as string]));
  tenantKeys.tsunaguTenantKeys = { at: Date.now(), keys };
  return keys.get(tenantId) ?? null;
}

/**
 * The most a creator can receive over Lightning now, read from the hub's own records (never the
 * creator's runtime, which a read would wake): the hub's side of her ready wBTC channel. Zero when
 * she has none; null when Lightning is off or the hub couldn't say.
 */
export async function lightningRoom(userId: string): Promise<bigint | null> {
  if (!lightningEnabled()) return null;
  const pocket = await payments.activePocket(userId, "main");
  if (!pocket?.tokenCiphertext) return 0n;
  try {
    const pubkey = await tenantPubkey(pocket.tenantId);
    if (!pubkey) return 0n;
    const wbtc = pocketSettings.wbtc;
    const { channels } = (await gateway.peerChannels(pubkey)) as { channels: Array<{ state: { state_name: string }; local_balance: string; funding_udt_type_script?: { code_hash: string; hash_type: string; args: string } | null }> };
    const ready = channels.filter((c) => c.state.state_name === "ChannelReady" && c.funding_udt_type_script && wbtc
      && c.funding_udt_type_script.code_hash === wbtc.code_hash && c.funding_udt_type_script.hash_type === wbtc.hash_type && c.funding_udt_type_script.args.toLowerCase() === wbtc.args.toLowerCase());
    return ready.reduce((max, c) => (BigInt(c.local_balance) > max ? BigInt(c.local_balance) : max), 0n);
  } catch {
    return null;
  }
}

/** Can fans pay this creator with Lightning at all (so the page offers it)? */
export async function acceptsLightning(userId: string): Promise<boolean> {
  const room = await lightningRoom(userId);
  return room !== null && room > 0n;
}

/** A price in sats at today's rate, or the reason it can't be asked for. */
export async function priceInSats(units: bigint, asset: AssetId): Promise<bigint> {
  let sats: bigint | null = asset === "wbtc" ? units : null;
  if (sats === null) {
    const rates = await currentRates();
    const fresh = rates ? Date.now() - Date.parse(rates.at) <= CHARGE_RATE_MAX_AGE_MS : false;
    sats = rates && fresh ? satsFor(units, asset, { usdPerCkb: rates.perCkb.usd ?? null, usdPerBtc: rates.perBtc?.usd ?? null }) : null;
    if (sats === null) throw new LightningUnavailableError("Today's Bitcoin rate isn't available, so this can't be priced in sats yet. Nothing was taken; try again in a few minutes.", 503);
  }
  const problem = lightningAmountProblem(sats);
  if (problem) throw new LightningUnavailableError(problem, 400);
  return sats;
}

/**
 * The smallest price, in the asset's own units, that Lightning is offered for here today (ADR-112):
 * below it the bridge's fee would be more than a fifth of what the fan pays. Null when Lightning is
 * off, today's rate isn't available, or no price qualifies; the page then doesn't offer it.
 */
export async function lightningMinimum(asset: AssetId): Promise<bigint | null> {
  const settings = cchSettings();
  if (!settings) return null;
  if (asset === "wbtc") return smallestLightningPrice("wbtc", { usdPerCkb: null, usdPerBtc: null }, settings.fee);
  const rates = await currentRates().catch(() => null);
  if (!rates || Date.now() - Date.parse(rates.at) > CHARGE_RATE_MAX_AGE_MS) return null;
  return smallestLightningPrice(asset, { usdPerCkb: rates.perCkb.usd ?? null, usdPerBtc: rates.perBtc?.usd ?? null }, settings.fee);
}

/** Why a payment this size isn't offered over Lightning, in the fan's words, or null when it is. */
export function lightningFloorProblem(sats: bigint, settings: NonNullable<ReturnType<typeof cchSettings>>): string | null {
  if (lightningFeeAcceptable(sats, settings.fee)) return null;
  const fee = cchFee(sats, settings.fee.baseFeeSats, settings.fee.feeRatePerMillion);
  return `Lightning isn't offered for a payment this small: the Bitcoin bridge's fee (${formatAmount(fee, "wbtc")}) would be most of it. Pay from a Tsunagu pocket instead, or choose a larger amount. Nothing was taken.`;
}

export interface LightningStart {
  payeeUserId: string;
  payeePocket: PocketRow;
  blockId: string | null;
  purpose: string;
  /** The price as the block states it, and what it is in: kept for the receipt. */
  priceAsset: AssetId;
  priceAmount: bigint;
  description: string;
  clientAddress: string;
  /** Only use a pooled hash that carries this sealed key (unlocks). */
  requireWrapFor?: string;
  /** Records the purchase itself (a shop order, a note, the bill) in the same transaction. */
  record?: (tx: Tx, requestId: string) => Promise<void>;
}

export interface LightningCreated { id: string; key: string }

/**
 * Create a Lightning checkout. Nothing is left behind when it is refused: the request, its hold on
 * the creator's room and the purchase record are one transaction, and the hash of a refused order is
 * retired so it is never reused.
 */
export async function startLightning(s: LightningStart): Promise<LightningCreated> {
  const settings = cchSettings();
  if (!settings || !pocketSettings.wbtc) throw new LightningUnavailableError("Lightning payments aren't available here yet. Nothing was taken.");
  if (!s.payeePocket.tokenCiphertext) throw new LightningUnavailableError("This creator hasn't set up their pocket yet.");
  // Making an invoice wakes an away creator's runtime, and the hub then hands any payment it was
  // holding for her to that runtime, where it is stuck until its own lock expires (hours) instead of
  // coming back at its invoice's expiry (ADR-50; seen on the dev chain, 9 Dec). While a payment waits
  // for an away creator, no new invoice is made for her: the waiting fan's money stays safe.
  if (!isConnected(s.payeePocket)) {
    const [waiting] = await db.select({ n: count() }).from(paymentRequests)
      .where(and(eq(paymentRequests.payeeUserId, s.payeeUserId), gt(paymentRequests.expiresAt, new Date()), sql`(${paymentRequests.status} = 'waiting'
        or (${paymentRequests.status} = 'open' and exists (select 1 from ${lightningOrders} where ${lightningOrders.paymentRequestId} = ${paymentRequests.id} and ${lightningOrders.fanPaidAt} is not null)))`));
    if ((waiting?.n ?? 0) > 0) throw new LightningUnavailableError("This creator is away, and a payment is already waiting for them to come back. New Lightning payments open again once they're back. Nothing was taken.", 409);
  }
  const sats = await priceInSats(s.priceAmount, s.priceAsset);
  // The page doesn't offer Lightning below the floor; a request that asks anyway is refused here,
  // before an invoice is made or the bridge is called (ADR-112).
  const floorProblem = lightningFloorProblem(sats, settings);
  if (floorProblem) throw new LightningUnavailableError(floorProblem, 400);
  const clientKey = lightningClientKey(s.clientAddress);
  const key = randomBytes(24).toString("base64url");
  const now = new Date();
  const openLightning = and(eq(paymentRequests.status, "open"), gt(paymentRequests.expiresAt, now));
  // Every hub and bridge call is made outside the transaction (audit 05, P2-3): the creator's room
  // and the rates are read first; the checkout is recorded under its locks; then the invoice is made
  // and the bridge asked. A step that fails after the commit gives the request up (its invoice
  // cancelled first), so its hash is never handed out again.
  const context = await chargeContext(s.payeePocket, "wbtc");
  const { expirySeconds, finalExpiryDeltaMs } = settings.terms;
  const recorded = await db.transaction(async (tx) => {
      const [mine] = await tx.select({ n: count() }).from(lightningOrders).innerJoin(paymentRequests, eq(lightningOrders.paymentRequestId, paymentRequests.id))
        .where(and(eq(lightningOrders.clientKey, clientKey), openLightning, isNull(lightningOrders.fanPaidAt)));
      if ((mine?.n ?? 0) >= MAX_OPEN_LIGHTNING_PER_CLIENT) throw new LightningUnavailableError(`${MAX_OPEN_LIGHTNING_PER_CLIENT} Lightning invoices from this connection are still waiting to be paid. Pay one you have open, or try again once they expire (within the hour). Nothing was taken.`, 429);
      const [theirs] = await tx.select({ n: count() }).from(lightningOrders).innerJoin(paymentRequests, eq(lightningOrders.paymentRequestId, paymentRequests.id))
        .where(and(eq(paymentRequests.payeeUserId, s.payeeUserId), openLightning, isNull(lightningOrders.fanPaidAt)));
      if ((theirs?.n ?? 0) >= MAX_OPEN_LIGHTNING_PER_CREATOR) {
        // Each unpaid checkout holds one of her Lightning hashes until it expires, so the honest wait is
        // until the oldest one expires, not "a few seconds" (QA area I F7).
        const [oldest] = await tx.select({ at: min(paymentRequests.expiresAt) }).from(lightningOrders).innerJoin(paymentRequests, eq(lightningOrders.paymentRequestId, paymentRequests.id))
          .where(and(eq(paymentRequests.payeeUserId, s.payeeUserId), openLightning, isNull(lightningOrders.fanPaidAt)));
        const minutes = oldest?.at ? Math.max(1, Math.ceil((oldest.at.getTime() - Date.now()) / 60_000)) : null;
        throw new LightningUnavailableError(`${MAX_OPEN_LIGHTNING_PER_CREATOR} Lightning checkouts to this creator are already waiting to be paid. ${minutes ? `One frees up within ${minutes} minute${minutes === 1 ? "" : "s"}` : "One frees up when the oldest expires"}; you can also pay from a Tsunagu pocket. Nothing was taken.`, 429);
      }
      const filters: SQL[] = [eq(hashPool.userId, s.payeeUserId), isNull(hashPool.usedByRequestId), eq(hashPool.hashAlgorithm, "sha256"),
        s.payeePocket.role === "helper" ? eq(hashPool.pocketId, s.payeePocket.id) : isNull(hashPool.pocketId)];
      if (s.requireWrapFor) filters.push(sql`${hashPool.wrappedKeys} ? ${s.requireWrapFor}`);
      const [slot] = await tx.select({ id: hashPool.id, hash: hashPool.paymentHash }).from(hashPool).where(and(...filters)).orderBy(hashPool.createdAt).limit(1).for("update", { skipLocked: true });
      if (!slot) {
        if (isConnected(s.payeePocket)) throw new PayeeBusyError();
        throw new LightningUnavailableError("This creator needs to open Tsunagu once before Lightning payments can reach them. Nothing was taken.");
      }
      await reserveRoom(tx, s.payeeUserId, s.payeePocket, sats, "wbtc", context.limit);
      const [req] = await tx.insert(paymentRequests).values({
        payeeUserId: s.payeeUserId, payeePocketId: s.payeePocket.role === "helper" ? s.payeePocket.id : null, payerUserId: null, blockId: s.blockId, purpose: s.purpose,
        paymentHash: slot.hash, hashAlgorithm: "sha256", invoiceAddress: null, assetId: "wbtc", assetAmount: sats, kind: "instant",
        expiresAt: new Date(Date.now() + expirySeconds * 1000), platformFee: 0n, idempotencyKey: `lightning:${randomBytes(12).toString("hex")}`, quote: context.quote,
      }).returning();
      if (!req) throw new Error("payment request insert returned nothing");
      await tx.update(hashPool).set({ usedByRequestId: req.id }).where(eq(hashPool.id, slot.id));
      if (s.record) await s.record(tx, req.id);
      // The checkout counts toward the per-client and per-creator caps from this commit on; the
      // bridge's invoice and terms are filled in once it answers.
      await tx.insert(lightningOrders).values({
        paymentRequestId: req.id, accessKeyHash: keyHash(key), clientKey, bolt11: "", amountSats: sats, feeSats: 0n, cchStatus: "Pending",
        priceAsset: s.priceAsset, priceAmount: s.priceAmount,
      });
      return req;
    });
  try {
    const issued = await ensureInvoice(recorded, s.description, finalExpiryDeltaMs);
    // An away creator's runtime is put to sleep before the fan can pay, so the payment waits at the
    // hub for her (gate a, asleep run) instead of being handed to a runtime with no page to sign.
    await sleepIfAway(s.payeePocket);
    const order = await receiveBtc(issued.invoiceAddress);
    const problem = cchOrderProblem(order, { paymentHash: issued.paymentHash, sats, maxFeeSats: cchFee(sats, settings.maxBaseFeeSats, settings.maxFeeRatePerMillion) });
    if (problem) {
      log.error("lightning_order_refused", { problem, paymentHash: issued.paymentHash });
      throw new LightningUnavailableError("The Lightning bridge offered terms Tsunagu doesn't accept, so nothing was created. Please try again later.", 502);
    }
    await db.update(lightningOrders).set({
      bolt11: order.incoming_invoice?.Lightning as string, amountSats: BigInt(order.amount_sats), feeSats: BigInt(order.fee_sats), cchStatus: order.status, updatedAt: new Date(),
    }).where(eq(lightningOrders.paymentRequestId, issued.id));
    return { id: issued.id, key };
  } catch (e) {
    // Nothing is offered to the fan: the request is given up, its hub invoice cancelled if it was made.
    await abandonRecorded(recorded, "the Lightning checkout could not be completed").catch(log.failed("lightning_checkout_abandon_failed"));
    throw e;
  }
}

export interface LightningView {
  id: string;
  state: LightningFanState;
  purpose: string;
  /** The Lightning invoice to pay (BOLT11). */
  bolt11: string;
  paymentHash: string;
  /** What the fan pays, the bridge's fee included, and the fee alone (sats). */
  totalSats: string;
  feeSats: string;
  /** What reaches the creator (sats). */
  creatorSats: string;
  /** The price as the block states it: "5 RUSD", "100 CKB". */
  price: string;
  expiresAt: string;
  /** When a paid payment waiting for an away creator comes back to the fan, when known. */
  returnsAt: string | null;
  payeeName: string;
  payeeHandle: string;
  /** The creator's pocket isn't open now: a payment waits for her, or comes back at the expiry. */
  creatorAway: boolean;
  receipt: string | null;
  /** An unlock, once paid: the payment's secret (the fan's wallet holds it too) and the sealed key it opens. */
  unlock: { secret: string; wrap: string; assetId: string; mime: string; fileName: string } | null;
}

/** A Lightning checkout as its fan sees it, read fresh from the CCH; null for a wrong id or key. */
export async function lightningView(id: string, key: string): Promise<LightningView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[A-Za-z0-9_-]{20,64}$/.test(key)) return null;
  const [row] = await db.select({ o: lightningOrders, r: paymentRequests }).from(lightningOrders)
    .innerJoin(paymentRequests, eq(lightningOrders.paymentRequestId, paymentRequests.id)).where(eq(lightningOrders.paymentRequestId, id));
  if (!row) return null;
  const want = Buffer.from(row.o.accessKeyHash, "hex");
  const got = Buffer.from(keyHash(key), "hex");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let cch = row.o.cchStatus;
  let fanPaidAt = row.o.fanPaidAt;
  let status = row.r.status;
  if (!["Success", "Failed"].includes(cch) || !["paid", "failed", "refunded", "expired"].includes(status)) {
    const order: CchOrderView | null = await getCchOrder(row.r.paymentHash).catch(() => null);
    if (order?.status && order.status !== cch) {
      cch = order.status;
      if (cchFanPaid(cch) && !fanPaidAt) fanPaidAt = new Date();
      await db.update(lightningOrders).set({ cchStatus: cch, fanPaidAt, updatedAt: new Date() }).where(eq(lightningOrders.paymentRequestId, id));
    }
    status = (await payments.reconcile(id).catch(() => null)) ?? status;
  }
  const expired = row.r.expiresAt.getTime() <= Date.now();
  const state = lightningFanState({ cch, request: status, fanPaid: fanPaidAt !== null, expired });
  const [payee] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.r.payeeUserId));
  const [receipt] = state === "paid" ? await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, id)) : [];
  const [fresh] = await db.select({ lockExpiresAt: paymentRequests.lockExpiresAt }).from(paymentRequests).where(eq(paymentRequests.id, id));
  return {
    id, state, purpose: row.r.purpose, bolt11: row.o.bolt11, paymentHash: row.r.paymentHash,
    totalSats: row.o.amountSats.toString(), feeSats: row.o.feeSats.toString(), creatorSats: row.r.assetAmount.toString(),
    price: formatAmount(row.o.priceAmount, row.o.priceAsset as AssetId), expiresAt: row.r.expiresAt.toISOString(),
    returnsAt: state === "waiting-for-creator" ? (fresh?.lockExpiresAt ?? row.r.expiresAt).toISOString() : null,
    payeeName: payee?.name || payee?.handle || "", payeeHandle: payee?.handle ?? "",
    creatorAway: !(await payeePocketOpen(row.r.payeeUserId, row.r.payeePocketId)),
    receipt: receipt?.slug ?? null,
    unlock: state === "paid" && row.r.purpose === "unlock" ? await unlockFor(row.r.paymentHash, row.r.payeeUserId, row.r.blockId) : null,
  };
}

/** Is the pocket that receives this payment open now (seen in the last few seconds)? */
async function payeePocketOpen(payeeUserId: string, payeePocketId: string | null): Promise<boolean> {
  const pocket = payeePocketId ? await payments.pocketById(payeePocketId) : await payments.activePocket(payeeUserId, "main");
  return pocket ? isConnected(pocket) : false;
}

/** The fan's way into a paid unlock: the payment's secret and the content key sealed to it. */
async function unlockFor(paymentHash: string, payeeUserId: string, blockId: string | null): Promise<LightningView["unlock"]> {
  if (!blockId) return null;
  const { unlockBlock } = await import("./unlocks");
  const { mediaAssets } = await import("@tsunagu/db");
  const block = await unlockBlock(blockId);
  const assetId = block?.config.assetId;
  if (!assetId) return null;
  const [slot] = await db.select({ wrapped: hashPool.wrappedKeys }).from(hashPool).where(and(eq(hashPool.paymentHash, paymentHash), eq(hashPool.userId, payeeUserId)));
  const wrap = (slot?.wrapped as Record<string, string> | null)?.[assetId];
  const secret = await swapPreimage(paymentHash);
  if (!wrap || !secret || `0x${createHash("sha256").update(Buffer.from(secret.slice(2), "hex")).digest("hex")}` !== paymentHash) return null;
  const [asset] = await db.select({ mime: mediaAssets.mime, fileName: mediaAssets.fileName }).from(mediaAssets).where(eq(mediaAssets.id, assetId));
  return { secret, wrap, assetId, mime: asset?.mime ?? "application/octet-stream", fileName: asset?.fileName ?? "file" };
}

