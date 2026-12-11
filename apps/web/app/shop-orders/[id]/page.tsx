import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { refundView } from "@/lib/refunds";
import { shopOrderView } from "@/lib/shop";
import { RefundPanel } from "../../_ui/RefundPanel";
import { OrderStatus } from "./OrderStatus";

export const metadata: Metadata = { title: "Order" };

/** One shop order, for its buyer (F_ShopPaid) or its seller. No one else can open it. */
export default async function ShopOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const view = await shopOrderView((await params).id);
  if (!view || (user.id !== view.buyerId && user.id !== view.creatorId)) notFound();
  const role = user.id === view.creatorId ? "seller" : "buyer";
  // A paid or refunded order can be refunded by the seller and shows its refund to the buyer (ADR-190).
  const refund = view.paid === "paid" || view.paid === "refunded" ? await refundView(view.requestId, user.id) : null;
  return (
    <div className="phone">
      <OrderStatus view={view} role={role} />
      {refund && (
        <section className="status-body" style={{ paddingTop: 0 }} aria-label="Refund">
          <RefundPanel view={refund} role={role === "seller" ? "creator" : "payer"} {...(role === "seller" ? { settings: pocketSettings, rpId: rp.id } : {})} />
        </section>
      )}
    </div>
  );
}
