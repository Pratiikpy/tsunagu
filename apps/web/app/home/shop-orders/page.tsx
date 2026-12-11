import { signInPath } from "@/lib/sign-in";
import { formatAmount } from "@tsunagu/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { ordersToSend } from "@/lib/shop";
import { CreatorNav } from "../../_ui/CreatorNav";
import { EditHeader } from "../../_ui/Scene";
import { EmptyState } from "../../_ui/EmptyState";
import { LocalTime } from "../../_ui/LocalTime";

export const metadata: Metadata = { title: "Orders to send" };

/** Paid shop orders (C_Orders): those to send first, then those already sent. */
export default async function ShopOrdersPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const orders = await ordersToSend(user.id);
  // Each order sits in the one group its state says: to send, sent (waiting for the buyer), received.
  const live = orders.filter((o) => o.paid === "paid");
  const refunded = orders.filter((o) => o.paid === "refunded");
  const toSend = live.filter((o) => o.status === "new");
  const sent = live.filter((o) => o.status === "sent");
  const received = live.filter((o) => o.status === "received");
  const row = (o: (typeof orders)[number]) => (
    <li key={o.id}><Link href={`/shop-orders/${o.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid={o.paid === "refunded" ? "order-refunded" : o.status === "new" ? "order-to-send" : "order-sent"}>
      <span className="grow"><strong>{o.buyerName} · {o.title}{o.variantLabel ? ` (${o.variantLabel})` : ""}{o.quantity > 1 ? ` × ${o.quantity}` : ""}</strong>
        <span className="sub">{o.delivery?.label ?? ""} · {formatAmount(BigInt(o.total), o.assetId)}{o.discount ? ` with code ${o.discount.code}` : ""}{o.paidAt && <> · paid <LocalTime iso={o.paidAt} style="date" /></>}</span></span>
      <span className="stamp">{o.paid === "refunded" ? "Refunded" : o.status === "new" ? "Send" : o.status === "sent" ? "Sent" : "Received"}</span>
    </Link></li>
  );
  return (
    <div className="phone wide">
      <EditHeader art="/art/boardcorders-1.svg" bg="var(--matcha-light)" back={{ href: "/home", label: "Back to My page" }} title="Orders to send" jp="おくる" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }}>
        {orders.length === 0 && <EmptyState cast="parcel" title="Nothing to send yet" testId="orders-empty"
          line="When someone buys from your shop, the order lands here with how they want to get it."
          action={{ href: "/home/add", label: "Add a shop item" }} />}
        {toSend.length > 0 && <section className="block-list" aria-label="To send"><span className="sub">To send · {toSend.length}</span><ol>{toSend.map(row)}</ol></section>}
        {sent.length > 0 && <section className="block-list" aria-label="Sent"><span className="sub">Sent, waiting for the buyer · {sent.length}</span><ol>{sent.map(row)}</ol></section>}
        {received.length > 0 && <section className="block-list" aria-label="Received"><span className="sub">Received · {received.length}</span><ol>{received.map(row)}</ol></section>}
        {refunded.length > 0 && <section className="block-list" aria-label="Refunded"><span className="sub">Refunded · {refunded.length}</span><ol>{refunded.map(row)}</ol></section>}
        <Link href="/home/discounts" className="see-all" data-testid="discounts-link">Discount codes for your shop</Link>
        {orders.length > 0 && <a href="/api/shop/orders/export" className="btn second plain" download data-testid="shop-orders-export">Download orders as a spreadsheet</a>}
        {orders.length > 0 && <p className="hint">Can&apos;t send one? Open it and refund it in full from your pocket. Buyers with a pocket see Sent, with your note, the moment you mark it. Someone who paid with Lightning has no account: reach them the way their note says, and mark it received once they have it.</p>}
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}
