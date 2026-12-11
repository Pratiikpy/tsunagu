import { and, eq } from "drizzle-orm";
import { formatAmount, TIP_MAX, TIP_MIN, tipAmountAllowed, validateMessage } from "@tsunagu/core";
import { messages, paymentRequests, tipPrivacy, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { liveTipBlock } from "@/lib/blocks";
import { AssetUnavailableError, ChargeLimitError, createInstantCharge, PayeeBusyError, ReceiveLimitError, receivingPocket, sleepIfAway } from "@/lib/charge";
import { db, jsonError, log, requireUser } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";

/** Start a tip: claim one of the creator's pool hashes and create her payment request. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const idem = request.headers.get("idempotency-key");
  if (!idem || idem.length > 100) return jsonError(400, "Missing Idempotency-Key");
  const [already] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
  if (already) return Response.json({ id: already.id, invoice: already.invoiceAddress, paymentHash: already.paymentHash, price: (already.assetAmount + already.platformFee).toString(), payAsset: already.assetId });

  const body = (await request.json().catch(() => null)) as { handle?: unknown; blockId?: unknown; price?: unknown; message?: unknown; asset?: unknown; private?: unknown; anonymous?: unknown } | null;
  if (typeof body?.handle !== "string" || typeof body.blockId !== "string") return jsonError(400, "Missing creator or tip jar");
  if (typeof body.price !== "string" || !/^\d{1,30}$/.test(body.price)) return jsonError(400, "The amount must be a whole number of the smallest unit, above zero. Nothing was taken.");
  const price = BigInt(body.price);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message && !validateMessage(message).ok) return jsonError(400, "Notes are at most 280 characters");

  const [payee] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName }).from(users).where(eq(users.handle, body.handle));
  if (!payee) return jsonError(404, "No one has this link");
  if (payee.id === user.id) return jsonError(400, "You can't tip yourself");
  // The creator's own tip jar decides what may be paid: its amounts, and whether notes are taken.
  const block = await liveTipBlock(payee.id, body.blockId);
  if (!block) return jsonError(404, "This tip jar is no longer on the page");
  // The amount means what the page that sent it showed: a page opened before the jar changed asset
  // is told to reload, never charged the same number in the other asset.
  if (body.asset !== undefined && body.asset !== block.asset) {
    return jsonError(409, `This tip jar now takes ${block.asset === "rusd" ? "RUSD" : "CKB"}. Reload the page to send a treat.`);
  }
  let config;
  try { config = await priced(block); } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    throw e;
  }
  // A tip jar priced locally: the page showed its amounts at the rate when it opened. If the rate
  // has moved since, the fan is told the new amount and sends again; nothing is changed silently.
  if (block.local && !block.config.anyAmount && !config.amounts.includes(price)) {
    const near = config.amounts.find((a) => (a > price ? a - price : price - a) * 100n <= a * 5n);
    if (near !== undefined) {
      return Response.json({ error: `The price moved with the exchange rate since this page opened: it is now ${formatAmount(near, block.asset)}. Reload the page to send it.`, price: near.toString() }, { status: 409 });
    }
  }
  if (!tipAmountAllowed(config, price)) {
    const offered = config.amounts.map((a) => formatAmount(a, block.asset)).join(", ");
    return jsonError(400, config.anyAmount ? `Treats are between ${formatAmount(TIP_MIN, block.asset)} and ${formatAmount(TIP_MAX, block.asset)}` : `This tip jar takes ${offered}`);
  }
  if (message && !block.config.messages) return jsonError(400, "This tip jar doesn't take notes");
  const payeePocket = await receivingPocket(payee.id);
  if (!payeePocket?.tokenCiphertext) return jsonError(409, `${payee.displayName || payee.handle} hasn't set up their pocket yet`);

  try {
    const created = await db.transaction(async (tx) => {
      const req = await createInstantCharge(tx, {
        payeeUserId: payee.id, payeePocket, payerUserId: user.id, blockId: block.id, purpose: "tip", price,
        description: `Tip for ${payee.handle}`, idempotencyKey: idem, asset: block.asset,
      });
      // A note kept between fan and creator stays off the wall; a tip without a name keeps it off public places (ADR-165).
      if (req && message) await tx.insert(messages).values({ paymentRequestId: req.id, body: message, public: body.private !== true });
      if (req && body.anonymous === true) await tx.insert(tipPrivacy).values({ paymentRequestId: req.id, anonymous: true });
      return req;
    });
    if (!created) return jsonError(409, `${payee.displayName || payee.handle} needs to open Tsunagu before this can be bought`);
    // T-16: while the creator is away, keep her tenant asleep so the payment waits (bounded) instead of hanging.
    await sleepIfAway(payeePocket);
    return Response.json({ id: created.id, invoice: created.invoiceAddress, paymentHash: created.paymentHash, price: price.toString(), payAsset: created.assetId });
  } catch (e) {
    // A double tap: the same request arrived twice at once and the other one stored it first.
    // Answer with that one, as a repeat would be answered (QA area G).
    if ((e as { code?: string; cause?: { code?: string } }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
      const [first] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.payerUserId, user.id), eq(paymentRequests.idempotencyKey, idem)));
      if (first) return Response.json({ id: first.id, invoice: first.invoiceAddress, paymentHash: first.paymentHash, price: (first.assetAmount + first.platformFee).toString(), payAsset: first.assetId });
    }
    if (e instanceof ChargeLimitError) return jsonError(429, e.message);
    if (e instanceof ReceiveLimitError || e instanceof AssetUnavailableError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof HubError) {
      log.error("payment_request_hub_error", { error: e.message });
      return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again.");
    }
    throw e;
  }
}

export const dynamic = "force-dynamic";
