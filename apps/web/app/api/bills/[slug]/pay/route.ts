import { eq } from "drizzle-orm";
import { invoices, paymentRequests } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { invoiceBySlug } from "@/lib/invoices";
import { PayeeBusyError, ChargeLimitError, createInstantCharge, receivingPocket, sleepIfAway , ReceiveLimitError} from "@/lib/charge";
import { db, jsonError, log, requireUser } from "@/lib/server";

/**
 * Pay an invoice from its link (F_InvoicePay). The invoice row is locked: one payment at a time,
 * and a paid or cancelled invoice cannot be paid again.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await invoiceBySlug((await params).slug);
  if (!view) return jsonError(404, "No such bill");
  if (view.issuerId === user.id) return jsonError(400, "You can't pay your own invoice");
  if (view.state === "paid") return jsonError(409, "This bill is already paid");
  if (view.state === "void") return jsonError(409, `${view.issuerName} cancelled this bill`);
  const issuerPocket = await receivingPocket(view.issuerId);
  if (!issuerPocket?.tokenCiphertext) return jsonError(409, `${view.issuerName} hasn't set up their pocket yet`);
  const total = BigInt(view.total);
  try {
    const out = await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, view.id)).for("update");
      if (!inv || inv.status !== "open") return { refuse: "This bill can't be paid now" } as const;
      if (inv.paymentRequestId) {
        const [prev] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, inv.paymentRequestId));
        if (prev && ["open", "waiting", "held"].includes(prev.status) && prev.expiresAt > new Date()) {
          if (prev.payerUserId !== user.id) return { refuse: "Someone is paying this bill right now" } as const;
          return { req: prev };
        }
      }
      const req = await createInstantCharge(tx, {
        payeeUserId: view.issuerId, payeePocket: issuerPocket, payerUserId: user.id, blockId: null, purpose: "invoice", price: total,
        description: `${view.number} ${view.title}`, idempotencyKey: `invoice:${view.id}:${crypto.randomUUID()}`, asset: view.assetId,
      });
      if (!req) return null;
      await tx.update(invoices).set({ paymentRequestId: req.id }).where(eq(invoices.id, view.id));
      return { req };
    });
    if (out === null) return jsonError(409, `${view.issuerName} needs to open Tsunagu before this bill can be paid`);
    if ("refuse" in out) return jsonError(409, out.refuse ?? "This bill can't be paid now");
    await sleepIfAway(issuerPocket);
    return Response.json({ id: out.req.id, invoice: out.req.invoiceAddress, paymentHash: out.req.paymentHash, price: total.toString(), payAsset: out.req.assetId });
  } catch (e) {
    if (e instanceof ChargeLimitError) return jsonError(429, e.message);
    if (e instanceof ReceiveLimitError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof HubError) { log.error("bill_hub_error", { error: e.message }); return jsonError(502, "The network couldn't create this payment. Nothing was charged. Please try again."); }
    throw e;
  }
}
