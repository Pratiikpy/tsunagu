import "server-only";
import { eq } from "drizzle-orm";
import { DELIVERY_NOTE_MAX, formatAmount, tipAmountAllowed, TIP_MAX, TIP_MIN, validateMessage, type AssetId } from "@tsunagu/core";
import { blocks, invoices, messages, paymentRequests, shopOrders, users } from "@tsunagu/db";
import { liveTipBlock } from "./blocks";
import { receivingPocket } from "./charge";
import { invoiceBySlug } from "./invoices";
import { LightningUnavailableError, startLightning, type LightningCreated, type LightningStart } from "./lightning";
import { priced, RatesUnavailableError } from "./local-pricing";
import { db } from "./server";
import { shopBlock, unitsInCheckout, unitsLeft, unitsTaken } from "./shop";
import { unlockBlock } from "./unlocks";
import { quoteShop, recheckInTx, recordShopDetails, shopQuoteInput, ShopQuoteRefused, variantUnitsTaken, type ShopQuote } from "./shop-quote";


/** How long "how to reach you" may be on a Lightning shop order. */
export const LIGHTNING_CONTACT_MAX = 120;
/**
 * What a Lightning checkout can buy: the instant blocks only (PLAN 10.1). Held flows (group orders,
 * goals, questions, commissions) stay in CKB or RUSD: the CCH holds a Lightning payment for about
 * 30 h at most, and they need up to 12 days (research/cch-spike/FINDINGS.md, NO-GO for holds).
 */
export type LightningKind = "tip" | "shop" | "unlock" | "invoice";

/** A refusal with the HTTP status it is answered with. Nothing was created. */
export class CheckoutRefused extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

const refuse = (status: number, message: string): never => { throw new CheckoutRefused(status, message); };

async function pricedOr503<T extends object>(view: Parameters<typeof priced<T>>[0]): Promise<T> {
  try { return await priced(view); } catch (e) {
    if (e instanceof RatesUnavailableError) refuse(503, e.message);
    throw e;
  }
}

async function payeeAndPocket(userId: string) {
  const [payee] = await db.select({ id: users.id, handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, userId));
  const pocket = await receivingPocket(userId);
  const name = payee?.name || payee?.handle || "This creator";
  if (!payee || !pocket?.tokenCiphertext) refuse(409, `${name} hasn't set up their pocket yet`);
  return { payee: payee as NonNullable<typeof payee>, pocket: pocket as NonNullable<typeof pocket>, name };
}

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** A treat to a tip jar: an offered amount (or an own amount if the jar takes any), and a note if it takes notes. */
async function tip(body: Body): Promise<Omit<LightningStart, "clientAddress">> {
  const handle = str(body.handle).toLowerCase();
  const blockId = str(body.blockId);
  const raw = str(body.price);
  if (!handle || !blockId) refuse(400, "Missing creator or tip jar");
  if (!/^\d{1,30}$/.test(raw)) refuse(400, "The amount must be a whole number of the smallest unit, above zero. Nothing was taken.");
  const price = BigInt(raw);
  const message = str(body.message).trim();
  if (message && !validateMessage(message).ok) refuse(400, "Notes are at most 280 characters");
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.handle, handle));
  if (!user) refuse(404, "No one has this link");
  const block = await liveTipBlock((user as { id: string }).id, blockId);
  if (!block) return refuse(404, "This tip jar is no longer on the page");
  if (body.asset !== undefined && body.asset !== block.asset) refuse(409, `This tip jar now takes ${block.asset === "rusd" ? "RUSD" : "CKB"}. Reload the page to send a treat.`);
  const config = await pricedOr503(block);
  if (!tipAmountAllowed(config, price)) {
    refuse(400, config.anyAmount ? `Treats are between ${formatAmount(TIP_MIN, block.asset)} and ${formatAmount(TIP_MAX, block.asset)}` : `This tip jar takes ${config.amounts.map((a) => formatAmount(a, block.asset)).join(", ")}`);
  }
  if (message && !block.config.messages) refuse(400, "This tip jar doesn't take notes");
  const { payee, pocket } = await payeeAndPocket((user as { id: string }).id);
  return {
    payeeUserId: payee.id, payeePocket: pocket, blockId: block.id, purpose: "tip", priceAsset: block.asset, priceAmount: price,
    description: `Tip for ${payee.handle} (Lightning)`,
    record: message ? async (tx, requestId) => { await tx.insert(messages).values({ paymentRequestId: requestId, body: message, public: true }); } : undefined,
  };
}

/** One shop item, with how many and how it is delivered; stock is counted under the block's lock. */
async function shop(body: Body, clientAddress: string): Promise<Omit<LightningStart, "clientAddress">> {
  const block = await shopBlock(str(body.blockId));
  if (!block || block.status !== "live") return refuse(404, "This isn't for sale right now");
  const input = { ...shopQuoteInput(body as Parameters<typeof shopQuoteInput>[0]), from: clientAddress };
  const { quantity, deliveryId } = input;
  const contact = str(body.contact).trim();
  // A Lightning buyer has no account, so the only way the seller can reach them is what they give here (QA area I F2).
  if (contact.length < 3) refuse(400, "Add how the seller can reach you: an email, a Telegram name or a phone number.");
  if (contact.length > LIGHTNING_CONTACT_MAX) refuse(400, `Keep how to reach you under ${LIGHTNING_CONTACT_MAX + 1} characters`);
  const given = str(body.note).trim();
  const note = given ? `${given}
Reach me: ${contact}` : `Reach me: ${contact}`;
  const config = await pricedOr503(block);
  // Choice, delivery and code are priced the same way as a pocket checkout (ADR-220, ADR-221).
  let quote: ShopQuote;
  try { quote = await quoteShop(block, config, input); } catch (e) {
    if (e instanceof ShopQuoteRefused) return refuse(e.status, e.message);
    if (e instanceof RatesUnavailableError) return refuse(503, e.message);
    throw e;
  }
  const total = quote.total;
  const delivery = block.config.delivery.find((d) => d.id === deliveryId);
  if (!delivery) return refuse(400, `Choose how many (1 to ${block.config.maxPerOrder}) and how to get it`);
  if (given.length > DELIVERY_NOTE_MAX) refuse(400, `Keep the note under ${DELIVERY_NOTE_MAX + 1} characters`);
  if (delivery.kind === "courier" && given.length === 0) refuse(400, "Where should it be sent? Add the address in the note.");
  // Checked first without a lock, so a sold-out item never takes one of the creator's Lightning hashes.
  const leftNow = unitsLeft(block.config, await unitsTaken(block.id));
  if (leftNow !== null && leftNow < quantity) refuse(409, leftNow === 0 ? "Sold out for now." : `Only ${leftNow} left.`);
  if (quote.line.variant && quote.line.variant.stock !== null) {
    const variantLeft = Math.max(0, quote.line.variant.stock - await variantUnitsTaken(block.id, quote.line.variant.id));
    if (variantLeft < quantity) refuse(409, variantLeft === 0 ? `${quote.line.variant.label} is sold out for now.` : `Only ${variantLeft} left in ${quote.line.variant.label}.`);
  }
  const { payee, pocket } = await payeeAndPocket(block.userId);
  return {
    payeeUserId: payee.id, payeePocket: pocket, blockId: block.id, purpose: "shop_item", priceAsset: block.asset, priceAmount: total,
    description: `${block.title}${quote.line.variant ? ` (${quote.line.variant.label})` : ""} × ${quantity} (Lightning)`,
    async record(tx, requestId) {
      // Units in an unpaid Lightning checkout stay taken until its invoice expires (unitsTaken).
      await tx.select({ id: blocks.id }).from(blocks).where(eq(blocks.id, block.id)).for("update");
      const left = unitsLeft(block.config, await unitsTaken(block.id, tx));
      if (left !== null && left < quantity) {
        const inCheckout = await unitsInCheckout(block.id, tx);
        const pending = inCheckout > 0 ? ` ${inCheckout === 1 ? "One more is" : `${inCheckout} more are`} in someone's checkout; if it isn't paid, it's back here later.` : "";
        throw new CheckoutRefused(409, `${left === 0 ? "Sold out for now." : `Only ${left} left.`}${pending}`);
      }
      const refused = await recheckInTx(tx, block, quote, quantity);
      if (refused) throw new CheckoutRefused(409, refused);
      const [order] = await tx.insert(shopOrders).values({
        blockId: block.id, buyerUserId: null, paymentRequestId: requestId, quantity,
        delivery: { id: delivery.id, kind: delivery.kind, label: delivery.label, fee: delivery.fee.toString() }, deliveryNote: note || null,
      }).returning({ id: shopOrders.id });
      if (order) await recordShopDetails(tx, order.id, block.id, quote);
    },
  };
}

/** An unlock: paid on one of the creator's sha256 hashes that already carries the file's sealed key. */
async function unlock(body: Body): Promise<Omit<LightningStart, "clientAddress">> {
  const block = await unlockBlock(str(body.blockId));
  if (!block || block.status !== "live" || !block.config.assetId) return refuse(404, "This isn't for sale right now");
  const config = await pricedOr503(block);
  const { payee, pocket } = await payeeAndPocket(block.userId);
  return {
    payeeUserId: payee.id, payeePocket: pocket, blockId: block.id, purpose: "unlock", priceAsset: block.asset, priceAmount: config.price,
    description: `${block.title} (unlock, Lightning)`, requireWrapFor: block.config.assetId,
  };
}

/** A bill: one payment at a time, and never one that is paid or cancelled. */
async function bill(body: Body): Promise<Omit<LightningStart, "clientAddress">> {
  const view = await invoiceBySlug(str(body.slug));
  if (!view) return refuse(404, "No such bill");
  if (view.state === "paid") refuse(409, "This bill is already paid");
  if (view.state === "void") refuse(409, `${view.issuerName} cancelled this bill`);
  if (view.state === "paying") refuse(409, "Someone is paying this bill right now. If it isn't paid, it can be paid again once that payment expires.");
  const { payee, pocket } = await payeeAndPocket(view.issuerId);
  return {
    payeeUserId: payee.id, payeePocket: pocket, blockId: null, purpose: "invoice", priceAsset: view.assetId as AssetId, priceAmount: BigInt(view.total),
    description: `${view.number} ${view.title} (Lightning)`,
    async record(tx, requestId) {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, view.id)).for("update");
      if (!inv || inv.status !== "open") throw new CheckoutRefused(409, "This bill can't be paid now");
      if (inv.paymentRequestId) {
        const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, inv.paymentRequestId));
        if (prev && ["open", "waiting", "held"].includes(prev.status) && prev.expiresAt > new Date()) throw new CheckoutRefused(409, "Someone is paying this bill right now. If it isn't paid, it can be paid again once that payment expires.");
      }
      await tx.update(invoices).set({ paymentRequestId: requestId }).where(eq(invoices.id, view.id));
    },
  };
}

const KINDS: Record<LightningKind, (body: Body, clientAddress: string) => Promise<Omit<LightningStart, "clientAddress">>> = { tip, shop, unlock, invoice: bill };

/** Validate what is being bought, then create its Lightning checkout. */
export async function startLightningCheckout(body: Body, clientAddress: string): Promise<LightningCreated> {
  const kind = str(body.kind) as LightningKind;
  if (!(kind in KINDS)) refuse(400, "Lightning pays for treats, shop items, unlocks and bills. Group orders, goals and questions are paid in CKB or RUSD.");
  const start = await KINDS[kind](body, clientAddress);
  try {
    return await startLightning({ ...start, clientAddress });
  } catch (e) {
    if (e instanceof LightningUnavailableError) throw new CheckoutRefused(e.status, e.message);
    throw e;
  }
}
