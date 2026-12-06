import { and, count, eq, gt, isNull } from "drizzle-orm";
import { ccc } from "@ckb-ccc/core";
import { ASSET_INFO, formatCkb } from "@tsunagu/core";
import { paymentRequests, users } from "@tsunagu/db";
import { isConnected } from "@tsunagu/payments";
import { apiPayload, listApiBlocks } from "@/lib/api-access";
import { PayeeBusyError, ReceiveLimitError, createInstantCharge, receivingPocket } from "@/lib/charge";
import { db, jsonError, log, pocketSettings } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";

/** Unpaid app quotes a creator can have open at once, and how long each stays payable. */
const MAX_OPEN_APP_QUOTES = 10;
const APP_QUOTE_TTL_MS = 10 * 60_000;

/**
 * Pay-per-request access for apps and AI agents (C_EditApi), in the shape of HTTP 402:
 *
 * 1. Call without payment: the answer is 402 with a Fiber invoice for one request.
 * 2. Pay that invoice from your own Fiber node.
 * 3. Call again with `Authorization: Payment <preimage>`. Only the payer can know the preimage once
 *    the creator's pocket settled, so it proves payment. Each payment buys exactly one call.
 */
/** The fee rate per thousand that lets a payer's budget cover the platform fee (rounded up). */
function feeRatePerThousand(basisPoints: number): bigint {
  return BigInt(Math.ceil(basisPoints / 10));
}

export async function GET(request: Request, { params }: { params: Promise<{ handle: string }> }) {
  const handle = (await params).handle.toLowerCase();
  const [creator] = /^[a-z0-9_]{3,30}$/.test(handle) ? await db.select({ id: users.id, name: users.displayName }).from(users).where(eq(users.handle, handle)) : [];
  const block = creator ? (await listApiBlocks(creator.id, { liveOnly: true }))[0] : undefined;
  if (!creator || !block) return jsonError(404, "This creator has no access for apps");

  const auth = request.headers.get("authorization") ?? "";
  const m = /^Payment (0x)?([0-9a-f]{64})$/i.exec(auth.trim());
  if (m) {
    const hash = ccc.hashCkb(`0x${(m[2] as string).toLowerCase()}`);
    const [req] = await db.select({ id: paymentRequests.id }).from(paymentRequests)
      .where(and(eq(paymentRequests.paymentHash, hash), eq(paymentRequests.blockId, block.id), eq(paymentRequests.purpose, "api_call")));
    if (!req) return jsonError(401, "That payment is not for this API");
    // Single use: the first call with this proof wins; any repeat is refused.
    const [claimed] = await db.update(paymentRequests).set({ consumedAt: new Date(), status: "paid" })
      .where(and(eq(paymentRequests.id, req.id), isNull(paymentRequests.consumedAt))).returning({ id: paymentRequests.id });
    if (!claimed) return jsonError(409, "That payment was already used for a call; pay again for another");
    return Response.json(await apiPayload(creator.id, handle, block.config), { headers: { "cache-control": "no-store" } });
  }

  // No proof yet: quote one call. A creator who is fully offline can't settle, so say so instead.
  const pocket = await receivingPocket(creator.id);
  if (!pocket?.tokenCiphertext || !isConnected(pocket)) {
    return Response.json({ error: `${creator.name || handle} is offline right now and has no helper on. Try again later.` }, { status: 503, headers: { "retry-after": "300" } });
  }
  let config;
  try { config = await priced(block); } catch (e) {
    if (e instanceof RatesUnavailableError) return Response.json({ error: e.message }, { status: 503, headers: { "retry-after": "300" } });
    throw e;
  }
  // Quotes cost nothing to ask for, and each one holds a payment slot until it expires: so they
  // expire fast, and a creator has only so many open at once, leaving room for fans' payments.
  const [open] = await db.select({ n: count() }).from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, creator.id), eq(paymentRequests.purpose, "api_call"), eq(paymentRequests.status, "open"), gt(paymentRequests.expiresAt, new Date())));
  if ((open?.n ?? 0) >= MAX_OPEN_APP_QUOTES) {
    return Response.json({ error: "Too many unpaid requests are open for this creator. Pay one you already have, or try again in a few minutes." }, { status: 429, headers: { "retry-after": "120" } });
  }
  try {
    const req = await db.transaction((tx) => createInstantCharge(tx, {
      payeeUserId: creator.id, payeePocket: pocket, payerUserId: null, blockId: block.id, purpose: "api_call", price: config.pricePerRequest,
      description: `${block.title}: one request`, idempotencyKey: `api:${crypto.randomUUID()}`, ttlMs: APP_QUOTE_TTL_MS, asset: block.asset,
    }));
    if (!req) return Response.json({ error: "No payment slot is free right now. Try again in a minute." }, { status: 503, headers: { "retry-after": "60" } });
    // The asset the creator prices in: CKB (priceCkb kept for apps written before RUSD) or RUSD.
    const units = formatCkb(config.pricePerRequest);
    return Response.json({
      error: "Payment required", price: units, asset: ASSET_INFO[block.asset].symbol, ...(block.asset === "ckb" ? { priceCkb: units } : {}), invoice: req.invoiceAddress, paymentHash: req.paymentHash, expiresAt: req.expiresAt.toISOString(),
      // Tsunagu's 1% is the hub's routing fee: the invoice is for the creator's share, and the fee
      // budget the payer offers is the rest. With this budget the total is at most `price` (the hub
      // charges 1% of the forwarded amount, a hair under 1% of the price).
      // Fiber caps max_fee_amount by max_fee_rate (per thousand, default 5), so both are given.
      maxFeeAmount: `0x${req.platformFee.toString(16)}`,
      maxFeeRate: `0x${feeRatePerThousand(pocketSettings.platformFeeBasisPoints).toString(16)}`,
      how: "Pay the invoice from your Fiber node with send_payment, setting max_fee_amount to maxFeeAmount and max_fee_rate to maxFeeRate (Tsunagu's 1% fee, charged as routing); the total is at most price. Then repeat this request with the header Authorization: Payment <payment preimage>. Each payment buys one request.",
    }, { status: 402, headers: { "www-authenticate": `Payment realm="tsunagu", invoice="${req.invoiceAddress}", hash="${req.paymentHash}"`, "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof PayeeBusyError) return Response.json({ error: e.message }, { status: 503, headers: { "retry-after": "5" } });
    if (e instanceof ReceiveLimitError) return Response.json({ error: e.message }, { status: 409 });
    log.error("api_quote_failed", { error: String(e) });
    return jsonError(502, "The network couldn't create an invoice. Try again.");
  }
}
