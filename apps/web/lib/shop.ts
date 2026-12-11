import "server-only";
import type { LocalPricing } from "@tsunagu/core";
import { localOf, todayPrices } from "./local-pricing";
import { and, asc, desc, eq, gt, inArray, ne, or, sql } from "drizzle-orm";
import { assetOf, shopConfigFromJson, type AssetId, type ShopConfig } from "@tsunagu/core";
import { blocks, paymentRequests, shopOrderDetails, shopOrders, users } from "@tsunagu/db";
import { db, log, payments } from "./server";

export interface ShopBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: ShopConfig; local?: LocalPricing | null; userId: string;
  /** What buyers pay in: CKB, or RUSD when the creator chose it. */
  asset: AssetId }

export async function listShopBlocks(userId: string, opts: { liveOnly: boolean }): Promise<ShopBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "shop_item"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  return todayPrices(rows.flatMap((r) => {
    const config = shopConfigFromJson(r.config);
    return config && r.status !== "archived" ? [{ id: r.id, title: r.title, status: r.status, config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) }] : [];
  }));
}

export async function shopBlock(id: string): Promise<ShopBlockView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(blocks).where(and(eq(blocks.id, id), eq(blocks.type, "shop_item"), ne(blocks.status, "archived")));
  const config = r ? shopConfigFromJson(r.config) : null;
  const view = r && config ? { id: r.id, title: r.title, status: r.status as ShopBlockView["status"], config, local: localOf(r.config), userId: r.userId, asset: assetOf(r.currency) } : null;
  return view ? ((await todayPrices([view]))[0] ?? view) : null;
}

type Reader = Pick<typeof db, "select">;

/**
 * How long a checkout keeps its units while nothing has been paid. The buyer's pocket pays the
 * moment the order is made, so a checkout still unpaid after this was walked away from or failed.
 */
export const CHECKOUT_HOLD_MS = 2 * 60_000;

/**
 * Give back the units of checkouts nobody paid (QA area C, finding 3: a walked-away checkout held a
 * unit for an hour, so real buyers were told "Sold out"). Each one is given up only after the hub
 * confirms nothing is on its way and the creator's invoice is cancelled, so a late payment can
 * never take a unit that went to someone else (payments.abandonUnpaid). Checkouts the hub can't
 * read keep their units until the next try.
 */
export async function releaseStaleCheckouts(blockId: string): Promise<void> {
  const stale = await db.select({ id: paymentRequests.id }).from(shopOrders)
    .innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(and(eq(shopOrders.blockId, blockId), eq(paymentRequests.status, "open"), gt(paymentRequests.expiresAt, new Date()),
      sql`${paymentRequests.createdAt} < ${new Date(Date.now() - CHECKOUT_HOLD_MS)}`))
    .limit(20);
  for (const r of stale) await payments.abandonUnpaid(r.id).catch(log.failed("stale_checkout_release_failed", { requestId: r.id }));
}

/** Units in checkouts that are not paid yet: what "Sold out" would hide. */
export async function unitsInCheckout(blockId: string, reader: Reader = db): Promise<number> {
  const [r] = await reader.select({ n: sql<string>`coalesce(sum(${shopOrders.quantity}), 0)` }).from(shopOrders)
    .innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(and(eq(shopOrders.blockId, blockId), eq(paymentRequests.status, "open"), gt(paymentRequests.expiresAt, new Date())));
  return Number(r?.n ?? 0);
}

/**
 * Units taken: paid orders plus payments still under way. An unpaid payment stops counting once it
 * expires, so an abandoned checkout frees its stock by itself.
 */
export async function unitsTaken(blockId: string, reader: Reader = db): Promise<number> {
  const [r] = await reader.select({ n: sql<string>`coalesce(sum(${shopOrders.quantity}), 0)` }).from(shopOrders)
    .innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(and(eq(shopOrders.blockId, blockId), or(
      eq(paymentRequests.status, "paid"),
      and(inArray(paymentRequests.status, ["open", "waiting", "held"]), gt(paymentRequests.expiresAt, new Date())),
    )));
  return Number(r?.n ?? 0);
}

export function unitsLeft(config: ShopConfig, taken: number): number | null {
  return config.stock === null ? null : Math.max(0, config.stock - taken);
}

export interface ShopOrderView {
  id: string; blockId: string; title: string; quantity: number; delivery: { kind: string; label: string; fee: string } | null; note: string | null;
  status: "new" | "sent" | "received"; sentNote: string | null; sentAt: string | null; receivedAt: string | null;
  paid: "paid" | "waiting" | "failed" | "refunded"; paidAt: string | null; total: string; /** What `total` is in. */ assetId: AssetId;
  /** The order's payment request, followed by the buyer's page while it is on its way. */
  requestId: string;
  buyerId: string | null; buyerName: string; creatorId: string; creatorHandle: string; creatorName: string;
  /** The choice bought (ADR-220), or null for an item without choices. */
  variantLabel: string | null;
  /** The discount code used and what it took off, with the price before it (ADR-221); null without a code. */
  discount: { code: string; off: string; listTotal: string } | null;
}

/** One order with its payment's state, recomputed from the hub first. */
export async function shopOrderView(id: string): Promise<ShopOrderView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select({ o: shopOrders, b: blocks, r: paymentRequests, x: shopOrderDetails }).from(shopOrders)
    .innerJoin(blocks, eq(shopOrders.blockId, blocks.id)).innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .leftJoin(shopOrderDetails, eq(shopOrderDetails.orderId, shopOrders.id)).where(eq(shopOrders.id, id));
  if (!row) return null;
  const status = (await payments.reconcile(row.r.id).catch(() => row.r.status)) ?? row.r.status;
  const [creator] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.b.userId));
  const [buyer] = row.o.buyerUserId ? await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.o.buyerUserId)) : [];
  return {
    id: row.o.id, blockId: row.b.id, title: row.b.title, quantity: row.o.quantity, delivery: row.o.delivery as ShopOrderView["delivery"], note: row.o.deliveryNote,
    status: row.o.fulfilmentStatus as ShopOrderView["status"], sentNote: row.o.sentNote, sentAt: row.o.sentAt?.toISOString() ?? null, receivedAt: row.o.receivedAt?.toISOString() ?? null,
    requestId: row.r.id,
    paid: status === "paid" ? "paid" : status === "refunded" && row.r.heldAt ? "refunded" : status === "failed" || status === "expired" || status === "refunded" ? "failed" : "waiting",
    // When it was paid: stamped once with the move to paid (heldAt), unlike updatedAt (audit 05, P3-9).
    paidAt: status === "paid" ? (row.r.heldAt ?? row.r.updatedAt).toISOString() : null, total: (row.r.assetAmount + row.r.platformFee).toString(), assetId: assetOf(row.r.assetId),
    buyerId: row.o.buyerUserId, buyerName: buyer?.name || buyer?.handle || "Someone",
    creatorId: row.b.userId, creatorHandle: creator?.handle ?? "", creatorName: creator?.name || creator?.handle || "",
    variantLabel: row.x?.variantLabel ?? null,
    discount: row.x?.discountCode && row.x.discountAmount !== null ? { code: row.x.discountCode, off: row.x.discountAmount.toString(), listTotal: row.x.listTotal.toString() } : null,
  };
}

/** A creator's paid orders, newest first: those still to send, then those sent. */
export async function ordersToSend(creatorId: string): Promise<ShopOrderView[]> {
  const rows = await db.select({ id: shopOrders.id }).from(shopOrders).innerJoin(blocks, eq(shopOrders.blockId, blocks.id))
    .innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(and(eq(blocks.userId, creatorId), inArray(paymentRequests.status, ["paid", "open", "waiting", "refunded"])))
    .orderBy(desc(shopOrders.createdAt)).limit(100);
  const views = await Promise.all(rows.map((r) => shopOrderView(r.id)));
  return views.filter((v): v is ShopOrderView => v !== null && (v.paid === "paid" || v.paid === "refunded"));
}
