import { eq, sql } from "drizzle-orm";
import { formatCkb, grossForNet, settleAmountRefusal, settledAmount } from "@tsunagu/core";
import { ledgerSettlements, users } from "@tsunagu/db";
import { isMember, ledgerView } from "@/lib/ledgers";
import { chargeContext, chargeErrorResponse, createInstantCharge, ensureInvoice, ReceiveLimitError, receivingPocket, retryOnRetiredSlot, sleepIfAway } from "@/lib/charge";
import { db, jsonError, pocketSettings, requireUser } from "@/lib/server";

/** A refusal decided under the tab's lock: nothing was charged. */
class SettleRefused extends Error {
  constructor(message: string, public readonly status = 409, public readonly fits?: bigint) { super(message); }
}

/**
 * What a settle-up says when the receiver's pocket can't take the payment in one go: the part that
 * fits now, in plain words, and that the rest stays owed (QA area E, finding 1).
 */
function tooBigFor(name: string, fits: bigint): string {
  return fits > 0n
    ? `${name} can take at most ${formatCkb(fits)} CKB in one payment right now. Pay ${formatCkb(fits)} CKB now; the rest stays on the tab for you to pay next. Nothing was taken.`
    : `${name}'s pocket can't take any more money right now. Nothing was taken; you can pay once they have spent or taken some out.`;
}

/**
 * Pay what I owe one person, all of it or a part (`amount`, what they receive, in shannons). The
 * payer covers Tsunagu's 1% fee so the receiver gets exactly that amount, and the tab counts each part
 * to the shannon; a debt bigger than the receiver's pocket can take in one payment is paid in parts.
 * Only my own debts can be paid here.
 *
 * The plan is read, and the payment created, under one lock per tab: two taps (or two tabs) at the
 * same moment would otherwise both see the debt unpaid and both charge it (final audit, 7 Dec). Every
 * settle-up in a tab changes the plan for everyone in it, so the whole tab waits its turn, and a
 * payer with a payment still on its way here can't start another until it lands.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const ledgerId = (await params).id;
  if (!(await isMember(ledgerId, user.id))) return jsonError(404, "No such tab");
  const body = (await request.json().catch(() => null)) as { to?: unknown; amount?: unknown } | null;
  const to = typeof body?.to === "string" ? body.to : "";
  if (body?.amount !== undefined && (typeof body.amount !== "string" || !/^\d{1,30}$/.test(body.amount))) return jsonError(400, "The amount could not be read");
  const part = typeof body?.amount === "string" ? BigInt(body.amount) : null;
  try {
    // Everything that reads the hub happens before the lock: the tab's payments are reconciled, the
    // receiver's room read (audit 05, P2-3 and P2-4). Under the lock only stored facts are read, on
    // the transaction's own connection.
    const before = await ledgerView(ledgerId);
    if (!before) throw new SettleRefused("No such tab", 404);
    if (!before.members.some((m) => m.id === to)) throw new SettleRefused("You don't owe them anything now");
    const [receiver] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, to));
    const name = receiver?.name || receiver?.handle || "They";
    const receiverPocket = await receivingPocket(to);
    if (!receiverPocket?.tokenCiphertext) throw new SettleRefused(`${name} hasn't set up a pocket yet`);
    const idem = request.headers.get("idempotency-key") ?? `settle:${ledgerId}:${crypto.randomUUID()}`;
    const out = await retryOnRetiredSlot(async () => {
      const context = await chargeContext(receiverPocket);
      const recorded = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ledger-settle:${ledgerId}`}))`);
        // Read after taking the lock: a settle-up that just finished is part of it.
        const view = await ledgerView(ledgerId, tx, false);
        if (!view) throw new SettleRefused("No such tab", 404);
        if (view.settlements.some((s) => s.from === user.id && s.status === "paying")) throw new SettleRefused("Your last payment here is still on its way. Pay again once it lands");
        const owed = view.plan.find((p) => p.from === user.id && p.to === to);
        if (!owed) throw new SettleRefused("You don't owe them anything now");
        const amount = part ?? BigInt(owed.amount);
        const refusal = settleAmountRefusal(BigInt(owed.amount), amount);
        if (refusal) throw new SettleRefused(refusal, 400);
        const gross = grossForNet(amount, pocketSettings.platformFeeBasisPoints);
        let req;
        try {
          req = await createInstantCharge(tx, {
            payeeUserId: to, payeePocket: receiverPocket, payerUserId: user.id, blockId: null, purpose: "settle_up", price: gross, idempotencyKey: idem, context,
          });
        } catch (e) {
          if (e instanceof ReceiveLimitError) throw new SettleRefused(tooBigFor(name, e.limit), 409, e.limit);
          throw e;
        }
        if (!req) throw new SettleRefused(`${name} needs to open Tsunagu before you can pay them`);
        await tx.insert(ledgerSettlements).values({ ledgerId, fromUserId: user.id, toUserId: to, amount: settledAmount(amount, req.assetAmount), paymentRequestId: req.id });
        return { req, gross, title: view.title };
      });
      return { ...recorded, req: await ensureInvoice(recorded.req, `Settle up: ${recorded.title}`) };
    });
    await sleepIfAway(receiverPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: out.gross.toString(), amount: out.req.assetAmount.toString() });
  } catch (e) {
    if (e instanceof SettleRefused) {
      return Response.json({ error: e.message, ...(e.fits !== undefined ? { fits: e.fits.toString() } : {}) }, { status: e.status });
    }
    const answer = chargeErrorResponse(e, "settle_hub_error");
    if (answer) return answer;
    throw e;
  }
}
