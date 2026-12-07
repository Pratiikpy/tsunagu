import { eq, sql } from "drizzle-orm";
import { grossForNet } from "@tsunagu/core";
import { ledgerSettlements, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { isMember, ledgerView } from "@/lib/ledgers";
import { PayeeBusyError, ChargeLimitError, createInstantCharge, receivingPocket, sleepIfAway, ReceiveLimitError } from "@/lib/charge";
import { db, jsonError, log, pocketSettings, requireUser } from "@/lib/server";

/** A refusal decided under the tab's lock: nothing was charged. */
class SettleRefused extends Error {}

/**
 * Pay what the simplified plan says I owe one person. The payer covers the 1% network fee so the
 * receiver gets the full amount and the debt clears exactly. Only my own debts can be paid here.
 *
 * The plan is read, and the payment created, under one lock per tab: two taps (or two tabs) at the
 * same moment would otherwise both see the debt unpaid and both charge it (final audit, 7 Dec). Every
 * settle-up in a tab changes the plan for everyone in it, so the whole tab waits its turn.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const ledgerId = (await params).id;
  if (!(await isMember(ledgerId, user.id))) return jsonError(404, "No such tab");
  const body = (await request.json().catch(() => null)) as { to?: unknown } | null;
  const to = typeof body?.to === "string" ? body.to : "";
  try {
    const out = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ledger-settle:${ledgerId}`}))`);
      // Read after taking the lock: a settle-up that just finished is part of it.
      const view = await ledgerView(ledgerId);
      if (!view) throw new SettleRefused("No such tab");
      if (view.settlements.some((s) => s.from === user.id && s.status === "paying")) throw new SettleRefused("Your last payment here is still on its way");
      const owed = view.plan.find((p) => p.from === user.id && p.to === to);
      if (!owed) throw new SettleRefused("You don't owe them anything now");
      // Only now is `to` known to be someone in this tab.
      const [receiver] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, to));
      const name = receiver?.handle ?? "They";
      const receiverPocket = await receivingPocket(to);
      if (!receiverPocket?.tokenCiphertext) throw new SettleRefused(`${name} hasn't set up a pocket yet`);
      const gross = grossForNet(BigInt(owed.amount), pocketSettings.platformFeeBasisPoints);
      const req = await createInstantCharge(tx, {
        payeeUserId: to, payeePocket: receiverPocket, payerUserId: user.id, blockId: null, purpose: "settle_up", price: gross,
        description: `Settle up: ${view.title}`, idempotencyKey: request.headers.get("idempotency-key") ?? `settle:${ledgerId}:${crypto.randomUUID()}`,
      });
      if (!req) throw new SettleRefused(`${name} needs to open Tsunagu before you can pay them`);
      await tx.insert(ledgerSettlements).values({ ledgerId, fromUserId: user.id, toUserId: to, amount: req.assetAmount, paymentRequestId: req.id });
      return { req, gross, receiverPocket };
    });
    await sleepIfAway(out.receiverPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: out.gross.toString() });
  } catch (e) {
    if (e instanceof SettleRefused) return jsonError(e.message === "No such tab" ? 404 : 409, e.message);
    if (e instanceof ChargeLimitError) return jsonError(429, e.message);
    if (e instanceof ReceiveLimitError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof HubError) { log.error("settle_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
