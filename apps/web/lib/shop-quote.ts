import "server-only";
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import {
  ASSET_INFO, discountedTotal, discountOff, discountRefusal, localToShannonsDown, normalizeDiscountCode, shopLine,
  type DiscountCode, type ShopConfig, type ShopLine,
} from "@tsunagu/core";
import { discountCodes, paymentRequests, shopOrderDetails, shopOrders } from "@tsunagu/db";
import { CHARGE_RATE_MAX_AGE_MS, perUnit, RatesUnavailableError } from "./local-pricing";
import { currentRates } from "./rates";
import { db } from "./server";
import type { ShopBlockView } from "./shop";

type Reader = Pick<typeof db, "select">;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A shop checkout refused before anything is charged, with the words the buyer sees. */
export class ShopQuoteRefused extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** What one order costs, with the choice and the code it used (ADR-220, ADR-221). */
export interface ShopQuote {
  readonly line: ShopLine;
  /** Before any discount. */
  readonly listTotal: bigint;
  /** What the buyer pays. */
  readonly total: bigint;
  readonly discount: { readonly id: string; readonly code: string; readonly off: bigint; readonly percent: number | null } | null;
}

export interface ShopQuoteInput {
  quantity: number; deliveryId: string; variantId: string | null; code: string | null;
  /** Who is asking (the client address), so codes can't be guessed by the thousand. */
  from?: string;
}

/** Wrong codes one address may try per creator per minute, in this process. */
export const CODE_MISSES_PER_MINUTE = 20;
const misses = new Map<string, { start: number; count: number }>();

/** Count a wrong code; true once this address has tried too many in the last minute. */
export function tooManyMisses(key: string, now: number): boolean {
  const m = misses.get(key);
  if (!m || now - m.start >= 60_000) {
    if (misses.size > 10_000) misses.clear();
    misses.set(key, { start: now, count: 1 });
    return false;
  }
  m.count += 1;
  return m.count > CODE_MISSES_PER_MINUTE;
}

/** Read what a buyer sent for a checkout. */
export function shopQuoteInput(body: { quantity?: unknown; deliveryId?: unknown; variantId?: unknown; code?: unknown } | null): ShopQuoteInput {
  const code = typeof body?.code === "string" && body.code.trim() ? normalizeDiscountCode(body.code).slice(0, 40) : null;
  return {
    quantity: typeof body?.quantity === "number" ? body.quantity : NaN,
    deliveryId: typeof body?.deliveryId === "string" ? body.deliveryId : "",
    variantId: typeof body?.variantId === "string" && body.variantId ? body.variantId : null,
    code,
  };
}

function codeOf(r: typeof discountCodes.$inferSelect): DiscountCode {
  return { code: r.code, kind: r.kind as DiscountCode["kind"], percent: r.percent, amount: r.amount, currency: r.currency, maxUses: r.maxUses, expiresAt: r.expiresAt, active: r.active, blockId: r.blockId };
}

/** A payment that still counts: paid, or under way and not expired (the same rule as stock). */
const stillCounts = () => or(
  eq(paymentRequests.status, "paid"),
  and(inArray(paymentRequests.status, ["open", "waiting", "held"]), gt(paymentRequests.expiresAt, new Date())),
);

/** Orders paid with this code, or being paid with it now. */
export async function codeUses(codeId: string, reader: Reader = db): Promise<number> {
  const [r] = await reader.select({ n: sql<string>`count(*)` }).from(shopOrderDetails)
    .innerJoin(shopOrders, eq(shopOrderDetails.orderId, shopOrders.id))
    .innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(and(eq(shopOrderDetails.discountCodeId, codeId), stillCounts()));
  return Number(r?.n ?? 0);
}

/** Units of one choice paid for or being paid for. */
export async function variantUnitsTaken(blockId: string, variantId: string, reader: Reader = db): Promise<number> {
  const [r] = await reader.select({ n: sql<string>`coalesce(sum(${shopOrders.quantity}), 0)` }).from(shopOrderDetails)
    .innerJoin(shopOrders, eq(shopOrderDetails.orderId, shopOrders.id))
    .innerJoin(paymentRequests, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .where(and(eq(shopOrderDetails.blockId, blockId), eq(shopOrderDetails.variantId, variantId), stillCounts()));
  return Number(r?.n ?? 0);
}

/** Units of each choice left to sell (null: no limit), for the page and the checkout. */
export async function variantsLeft(block: { id: string; config: ShopConfig }, reader: Reader = db): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  for (const v of block.config.variants) out[v.id] = v.stock === null ? null : Math.max(0, v.stock - await variantUnitsTaken(block.id, v.id, reader));
  return out;
}

/** A fixed code's amount in the block's asset: as is when it is in the asset, else at today's rate rounded down. */
async function fixedInAsset(d: DiscountCode, block: ShopBlockView): Promise<bigint | null> {
  if (d.kind !== "fixed" || d.amount === null) return null;
  if (d.currency === block.asset) return d.amount;
  if (block.asset === "rusd" && d.currency === "usd") return localToShannonsDown(d.amount, "usd", 1);
  const rates = await currentRates();
  const rate = perUnit(rates, block.asset, d.currency);
  const fresh = rates ? Date.now() - Date.parse(rates.at) <= CHARGE_RATE_MAX_AGE_MS : false;
  if (!rate || !fresh) throw new RatesUnavailableError(d.currency);
  return localToShannonsDown(d.amount, d.currency, rate);
}

/**
 * Price one order from the item's config as charged today (`config`, from `priced`): its choice,
 * delivery, and the code if one was typed. Refuses with the buyer's words; nothing is reserved.
 */
export async function quoteShop(block: ShopBlockView, config: ShopConfig, input: ShopQuoteInput, reader: Reader = db): Promise<ShopQuote> {
  const line = shopLine(config, input.quantity, input.deliveryId, input.variantId);
  if (!line) {
    throw new ShopQuoteRefused(400, block.config.variants.length > 0 && !block.config.variants.some((v) => v.id === input.variantId)
      ? "Choose which one you want"
      : `Choose how many (1 to ${block.config.maxPerOrder}) and how to get it`);
  }
  const listTotal = line.items + line.deliveryFee;
  if (!input.code) return { line, listTotal, total: listTotal, discount: null };
  const [row] = await reader.select().from(discountCodes).where(and(eq(discountCodes.userId, block.userId), eq(discountCodes.code, input.code)));
  if (!row) {
    if (input.from && tooManyMisses(`${input.from}|${block.userId}`, Date.now())) throw new ShopQuoteRefused(429, "Too many codes tried. Wait a minute, or pay without one.");
    throw new ShopQuoteRefused(400, "That code doesn't exist. Check the spelling, or pay without one.");
  }
  const d = codeOf(row);
  const refusal = discountRefusal(d, { now: new Date(), uses: await codeUses(row.id, reader), blockId: block.id, pricedIn: block.local?.currency ?? block.asset });
  if (refusal) throw new ShopQuoteRefused(409, `${refusal} You can pay without it.`);
  const off = discountOff(d, line.items, await fixedInAsset(d, block));
  if (off <= 0n) throw new ShopQuoteRefused(409, "This code takes nothing off this order. You can pay without it.");
  const after = discountedTotal(line.items, line.deliveryFee, off, ASSET_INFO[block.asset].symbol);
  if ("refusal" in after) throw new ShopQuoteRefused(409, after.refusal);
  return { line, listTotal, total: after.total, discount: { id: row.id, code: row.code, off, percent: d.percent } };
}

/**
 * Inside the checkout's transaction, with the block row already locked: lock the code and check it
 * and the choice's stock again, so two buyers can't both take the last use or the last unit.
 * Returns the refusal in words, or null when the order can go ahead.
 */
export async function recheckInTx(tx: Tx, block: ShopBlockView, quote: ShopQuote, quantity: number): Promise<string | null> {
  if (quote.line.variant && quote.line.variant.stock !== null) {
    const left = Math.max(0, quote.line.variant.stock - await variantUnitsTaken(block.id, quote.line.variant.id, tx));
    if (left < quantity) return left === 0 ? `${quote.line.variant.label} is sold out for now.` : `Only ${left} left in ${quote.line.variant.label}.`;
  }
  if (quote.discount) {
    const [row] = await tx.select().from(discountCodes).where(eq(discountCodes.id, quote.discount.id)).for("update");
    if (!row) return "That code was just removed. You can pay without it.";
    const refusal = discountRefusal(codeOf(row), { now: new Date(), uses: await codeUses(row.id, tx), blockId: block.id, pricedIn: block.local?.currency ?? block.asset });
    if (refusal) return `${refusal} You can pay without it.`;
  }
  return null;
}

/** Record the order's choice and code beside it (one row per order). */
export async function recordShopDetails(tx: Tx, orderId: string, blockId: string, quote: ShopQuote): Promise<void> {
  await tx.insert(shopOrderDetails).values({
    orderId, blockId, variantId: quote.line.variant?.id ?? null, variantLabel: quote.line.variant?.label ?? null,
    discountCodeId: quote.discount?.id ?? null, discountCode: quote.discount?.code ?? null, discountAmount: quote.discount?.off ?? null, listTotal: quote.listTotal,
  });
}

/** An order's choice and code, for its screens and receipt. */
export interface ShopOrderExtras { variantLabel: string | null; discountCode: string | null; discountAmount: string | null; listTotal: string | null }

export async function shopOrderExtras(orderId: string): Promise<ShopOrderExtras> {
  const [r] = await db.select().from(shopOrderDetails).where(eq(shopOrderDetails.orderId, orderId));
  return { variantLabel: r?.variantLabel ?? null, discountCode: r?.discountCode ?? null, discountAmount: r?.discountAmount?.toString() ?? null, listTotal: r?.listTotal.toString() ?? null };
}

/** The same for a payment request (the receipt reads by its request). */
export async function shopExtrasForRequest(requestId: string): Promise<ShopOrderExtras | null> {
  const [o] = await db.select({ id: shopOrders.id }).from(shopOrders).where(eq(shopOrders.paymentRequestId, requestId));
  return o ? shopOrderExtras(o.id) : null;
}
