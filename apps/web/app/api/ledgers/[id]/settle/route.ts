import { eq } from "drizzle-orm";
import { grossForNet } from "@tsunagu/core";
import { ledgerSettlements, users } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { isMember, ledgerView } from "@/lib/ledgers";
import { PayeeBusyError, ChargeLimitError, createInstantCharge, receivingPocket, sleepIfAway , ReceiveLimitError} from "@/lib/charge";
import { db, jsonError, log, pocketSettings, requireUser } from "@/lib/server";

/**
 * Pay what the simplified plan says I owe one person. The payer covers the 1% network fee so the
 * receiver gets the full amount and the debt clears exactly. Only my own debts can be paid here.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const ledgerId = (await params).id;
  if (!(await isMember(ledgerId, user.id))) return jsonError(404, "No such tab");
  const body = (await request.json().catch(() => null)) as { to?: unknown } | null;
  const to = typeof body?.to === "string" ? body.to : "";
  const view = await ledgerView(ledgerId);
  if (!view) return jsonError(404, "No such tab");
  if (view.settlements.some((s) => s.from === user.id && s.status === "paying")) return jsonError(409, "Your last payment here is still on its way");
  const owed = view.plan.find((p) => p.from === user.id && p.to === to);
  if (!owed) return jsonError(409, "You don't owe them anything now");
  const net = BigInt(owed.amount);
  const gross = grossForNet(net, pocketSettings.platformFeeBasisPoints);
  const receiverPocket = await receivingPocket(to);
  const [receiver] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, to));
  if (!receiverPocket?.tokenCiphertext) return jsonError(409, `${receiver?.handle ?? "They"} hasn't set up a pocket yet`);
  try {
    const out = await db.transaction(async (tx) => {
      const req = await createInstantCharge(tx, {
        payeeUserId: to, payeePocket: receiverPocket, payerUserId: user.id, blockId: null, purpose: "settle_up", price: gross,
        description: `Settle up: ${view.title}`, idempotencyKey: request.headers.get("idempotency-key") ?? `settle:${ledgerId}:${crypto.randomUUID()}`,
      });
      if (!req) return null;
      await tx.insert(ledgerSettlements).values({ ledgerId, fromUserId: user.id, toUserId: to, amount: req.assetAmount, paymentRequestId: req.id });
      return req;
    });
    if (!out) return jsonError(409, `${receiver?.handle ?? "They"} needs to open Tsunagu before you can pay them`);
    await sleepIfAway(receiverPocket);
    return Response.json({ id: out.id, invoice: out.invoiceAddress, paymentHash: out.paymentHash, price: gross.toString() });
  } catch (e) {
    if (e instanceof ChargeLimitError) return jsonError(429, e.message);
    if (e instanceof ReceiveLimitError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof HubError) { log.error("settle_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
