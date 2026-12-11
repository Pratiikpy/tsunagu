import { createHash } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { ccc } from "@ckb-ccc/core";
import { ASSET_INFO, clientAddressFrom, formatCkb } from "@tsunagu/core";
import { paymentRequests, users } from "@tsunagu/db";
import { isConnected } from "@tsunagu/payments";
import { apiCounts, apiPayload, apiReturnsSentence, apiServesNothing, listApiBlocks } from "@/lib/api-access";
import { chargeContext, createInstantCharge, ensureInvoice, PayeeBusyError, ReceiveLimitError, receivingPocket, retryOnRetiredSlot } from "@/lib/charge";
import { db, jsonError, log, payments, pocketSettings } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";

/** Unpaid app quotes a creator can have open at once, and how long each stays payable. */
const MAX_OPEN_APP_QUOTES = 10;
/** Unpaid quotes one client address can hold for a creator: no single caller can take every slot. */
const MAX_OPEN_APP_QUOTES_PER_CLIENT = 3;
const APP_QUOTE_TTL_MS = 10 * 60_000;

/** The asking client, as a hash of its address (the address itself is not stored). */
function requesterKey(request: Request): string {
  const address = clientAddressFrom(request.headers.get("x-forwarded-for"), process.env.TRUST_PROXY_HEADERS);
  return createHash("sha256").update(`tsunagu-app-quote:${address}`).digest("hex").slice(0, 32);
}

class QuoteLimitError extends Error {}

/**
 * Pay-per-request access for apps and AI agents (C_EditApi), in the shape of HTTP 402:
 *
 * 1. Call without payment: the answer is 402 with a Fiber invoice for one request.
 * 2. Pay that invoice from your own Fiber node.
 * 3. Call again with `Authorization: Payment <preimage>`. The preimage is revealed only by paying,
 *    so it proves payment (a bearer proof: the routing nodes, Tsunagu's hub included, learn it too).
 *    Each payment buys exactly one call.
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
    // Never spend a payment on an empty answer: if everything shared was taken down since the quote,
    // the proof stays unused and works once there is something to read (QA area E, finding 4).
    const payload = await apiPayload(creator.id, handle, block.config);
    if (apiServesNothing(payload)) return jsonError(409, "There is nothing to read here right now. This payment was not used: send the same proof again once there is.");
    // Single use: the first call with this proof wins; any repeat is refused. Recording it paid writes
    // its receipt and any collaborators' shares, as every other sale does.
    const served = await payments.servePaidCall(req.id, hash);
    if (served === "used") return jsonError(409, "That payment was already used for a call; pay again for another");
    if (served === "unpaid") return jsonError(401, "That payment did not go through; pay again for a call");
    return Response.json(payload, { headers: { "cache-control": "no-store" } });
  }

  // Nothing to read means nothing to sell: refuse before any invoice, so no app pays for an empty
  // answer (QA area E, finding 4). The count also tells the app what a paid call returns.
  const preview = await apiPayload(creator.id, handle, block.config);
  if (apiServesNothing(preview)) return jsonError(409, "This creator has nothing for apps to read right now. Nothing was charged.");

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
  // expire fast, a creator has only so many open at once, and one client only a few of those,
  // leaving room for fans' payments and other apps. Counted and created under one lock per creator,
  // so simultaneous asks can't all pass the count.
  const requester = requesterKey(request);
  try {
    const req = await retryOnRetiredSlot(async () => {
      const context = await chargeContext(pocket, block.asset);
      const recorded = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app-quotes:${creator.id}`}))`);
        const openQuotes = and(eq(paymentRequests.payeeUserId, creator.id), eq(paymentRequests.purpose, "api_call"), eq(paymentRequests.status, "open"), gt(paymentRequests.expiresAt, new Date()));
        const [all] = await tx.select({ n: count() }).from(paymentRequests).where(openQuotes);
        if ((all?.n ?? 0) >= MAX_OPEN_APP_QUOTES) throw new QuoteLimitError("Too many unpaid requests are open for this creator. Pay one you already have, or try again in a few minutes.");
        const [mine] = await tx.select({ n: count() }).from(paymentRequests).where(and(openQuotes, eq(paymentRequests.requesterKey, requester)));
        if ((mine?.n ?? 0) >= MAX_OPEN_APP_QUOTES_PER_CLIENT) throw new QuoteLimitError(`You have ${MAX_OPEN_APP_QUOTES_PER_CLIENT} unpaid requests open for this creator already. Pay one of them, or wait until they expire (10 minutes).`);
        const r = await createInstantCharge(tx, {
          payeeUserId: creator.id, payeePocket: pocket, payerUserId: null, blockId: block.id, purpose: "api_call", price: config.pricePerRequest,
          idempotencyKey: `api:${crypto.randomUUID()}`, ttlMs: APP_QUOTE_TTL_MS, asset: block.asset, context,
        });
        if (r) await tx.update(paymentRequests).set({ requesterKey: requester }).where(eq(paymentRequests.id, r.id));
        return r;
      });
      return recorded && ensureInvoice(recorded, `${block.title}: one request`);
    });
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
      // What paying buys, counted now: the answer is read at the moment of the paid call.
      returns: { description: apiReturnsSentence(block.config, preview), counts: apiCounts(preview) },
      maxFeeRate: `0x${feeRatePerThousand(pocketSettings.platformFeeBasisPoints).toString(16)}`,
      how: `Pay the invoice from your Fiber node with send_payment, setting max_fee_amount to maxFeeAmount and max_fee_rate to maxFeeRate (Tsunagu's ${pocketSettings.platformFeeBasisPoints / 100}% fee, collected by its hub as routing); the total is at most price. Then repeat this request with the header Authorization: Payment <payment preimage>. Each payment buys one request.`,
    }, { status: 402, headers: { "www-authenticate": `Payment realm="tsunagu", invoice="${req.invoiceAddress}", hash="${req.paymentHash}"`, "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof QuoteLimitError) return Response.json({ error: e.message }, { status: 429, headers: { "retry-after": "120" } });
    if (e instanceof PayeeBusyError) return Response.json({ error: e.message }, { status: 503, headers: { "retry-after": "5" } });
    if (e instanceof ReceiveLimitError) return Response.json({ error: e.message }, { status: 409 });
    log.error("api_quote_failed", { error: String(e) });
    return jsonError(502, "The network couldn't create an invoice. Try again.");
  }
}
