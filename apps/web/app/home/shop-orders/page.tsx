import { formatAmount } from "@tsunagu/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { ordersToSend } from "@/lib/shop";
import { CreatorNav } from "../../_ui/CreatorNav";
import { LocalTime } from "../../_ui/LocalTime";

export const metadata: Metadata = { title: "Orders to send" };

/** Paid shop orders (C_Orders): those to send first, then those already sent. */
export default async function ShopOrdersPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (!user.handle) redirect("/start");
  const orders = await ordersToSend(user.id);
  const toSend = orders.filter((o) => o.status === "new");
  const sent = orders.filter((o) => o.status !== "new");
  const row = (o: (typeof orders)[number]) => (
    <li key={o.id}><Link href={`/shop-orders/${o.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid={o.status === "new" ? "order-to-send" : "order-sent"}>
      <span className="grow"><strong>{o.buyerName} · {o.title}{o.quantity > 1 ? ` × ${o.quantity}` : ""}</strong>
        <span className="sub">{o.delivery?.label ?? ""} · {formatAmount(BigInt(o.total), o.assetId)}{o.paidAt && <> · paid <LocalTime iso={o.paidAt} style="date" /></>}</span></span>
      <span className="stamp">{o.status === "new" ? "Send" : o.status === "sent" ? "Sent" : "Received"}</span>
    </Link></li>
  );
  return (
    <div className="phone wide">
      <main className="pocket-body" style={{ gap: 14 }}>
        <Link href="/home" className="see-all">← My page</Link>
        <h1 className="display" style={{ margin: 0, fontSize: 24 }}>Orders to send <span lang="ja" className="sub" style={{ fontSize: 14 }}>おくる</span></h1>
        {orders.length === 0 && <p className="hint">Paid orders appear here with the buyer&apos;s delivery choice.</p>}
        {toSend.length > 0 && <section className="block-list" aria-label="To send"><span className="sub">To send · {toSend.length}</span><ol>{toSend.map(row)}</ol></section>}
        {sent.length > 0 && <section className="block-list" aria-label="Sent"><span className="sub">Sent · {sent.length}</span><ol>{sent.map(row)}</ol></section>}
        <p className="hint">Buyers see Sent, with your note, the moment you mark it.</p>
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}
