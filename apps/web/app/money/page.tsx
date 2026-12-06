import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, gte } from "drizzle-orm";
import { addToTotals, formatAmount, formatTotals, isZeroTotals, sumByAsset, totalsEntries, type AssetTotals } from "@tsunagu/core";
import { paymentRequests } from "@tsunagu/db";
import { campaignView, liveCampaignIds } from "@/lib/campaigns";
import { currentUser, db } from "@/lib/server";
import { ICONS as MONEY } from "../_boards/V3Money";
import { CreatorNav } from "../_ui/CreatorNav";
import { Svg } from "../_ui/Svg";
import { LocalTime } from "../_ui/LocalTime";
import { Thread } from "../_ui/Thread";
import { recentActivity } from "../pocket/activity";

export const metadata: Metadata = { title: "Money" };

const KIND: Record<string, string> = { tip: "Treats", group_order: "Orders" };
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long" });

/** The creator's money (design board V3Money): what waits for her, what she earned, her orders. */
export default async function MoneyPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (!user.handle) redirect("/start");
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [waiting, earnedRows, orderIds, activity] = await Promise.all([
    db.select({ assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount }).from(paymentRequests).where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "waiting"))),
    db.select({ purpose: paymentRequests.purpose, assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount }).from(paymentRequests)
      .where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "paid"), gte(paymentRequests.updatedAt, monthStart))),
    liveCampaignIds(user.id),
    recentActivity(user.id, 30),
  ]);
  const orders = (await Promise.all(orderIds.map((id) => campaignView(id)))).filter((o) => o !== null);
  const waitingTotals = sumByAsset(waiting);
  // Earned per kind, kept apart per asset: RUSD is never added to CKB.
  const byKind = new Map<string, AssetTotals>();
  for (const r of earnedRows) { const kind = KIND[r.purpose] ?? "Other"; byKind.set(kind, addToTotals(byKind.get(kind) ?? {}, r.assetId, r.amount)); }
  const earned = sumByAsset(earnedRows);
  const kindPills = [...byKind.entries()].flatMap(([kind, totals]) => totalsEntries(totals).map(([asset, amount]) => ({ key: `${kind}-${asset}`, text: `${kind} ${formatAmount(amount, asset)}` })));
  const incoming = activity.filter((a) => BigInt(a.amount) > 0n || a.status === "refunded").slice(0, 8);
  return (
    <div className="phone wide">
      <header className="money-scene">
        <img src="/art/boardv3money-1.svg" alt="" />
        <div className="money-title"><h1 className="display">Money</h1><span lang="ja">おかね</span></div>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 14 }}>
        {waiting.length > 0 && (
          <section aria-label="Waiting for you" className="card" style={{ background: "var(--yuzu-light)", gap: 10 }} data-testid="money-waiting">
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span className="tile" style={{ background: "var(--yuzu)" }}><Svg svg={MONEY[0]} /></span>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 700, lineHeight: 1.4 }}><strong>{waiting.length} {waiting.length === 1 ? "payment is" : "payments are"} waiting for you.</strong> Open your pocket to accept {waiting.length === 1 ? "it" : "them"} before {waiting.length === 1 ? "it goes" : "they go"} back.</p>
            </div>
            <Link href="/pocket" className="btn" style={{ height: 52 }}>Accept {formatTotals(waitingTotals)}</Link>
          </section>
        )}
        <nav aria-label="Selling tools" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Link href="/home/invoices" className="btn second plain" data-testid="money-invoices">Invoices</Link>
          <Link href="/home/shop-orders" className="btn second plain">Orders to send</Link>
          <Link href="/home/stats" className="btn second plain" data-testid="money-stats" style={{ gridColumn: "1 / -1" }}>Stats</Link>
        </nav>
        {/* A file download, not a page: a plain link (prefetching a CSV would waste a query). */}
        <a href="/api/money/export" className="see-all" download data-testid="money-export" style={{ alignSelf: "flex-start" }}>Download all payments (CSV, for your records)</a>
        <section aria-labelledby="earned-title" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="kv"><h2 id="earned-title" style={{ margin: 0, fontSize: 13.5, fontWeight: 900, color: "var(--sub)" }}>Earned this month</h2><span className="sub">{MONTH.format(new Date())}</span></div>
          <div className="card" style={{ gap: 8 }}>
            <span className="display" style={{ fontSize: 30 }} data-testid="money-earned">{formatTotals(earned)}</span>
            <div className="ways">{kindPills.map((p) => <span key={p.key} className="pill">{p.text}</span>)}</div>
            {isZeroTotals(earned) && <span className="sub">Paid treats and orders this month add up here.</span>}
          </div>
        </section>
        {orders.length > 0 && (
          <section aria-label="Group orders" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {orders.map((o) => (
              <Link key={o.id} href={`/home/orders/${o.id}`} className="card press" style={{ textDecoration: "none", color: "var(--ink)", gap: 6 }}>
                <div className="kv"><strong style={{ textAlign: "left" }}>{o.title}</strong><span className="stamp">{o.status === "filled" ? "Full" : o.status === "open" ? "Open" : "Settling"}</span></div>
                <Thread joined={o.joined} target={o.target} />
                <span className="sub">{formatAmount(BigInt(o.unitPrice) * BigInt(o.joined), o.assetId)} held · {o.joined} of {o.target} · closes <LocalTime iso={o.deadline} style="date" /></span>
              </Link>
            ))}
          </section>
        )}
        <section className="activity" aria-labelledby="latest-title">
          <h2 id="latest-title">Latest</h2>
          {incoming.length === 0 ? <p className="sub">Payments to you show up here.</p> : (
            <ul>{incoming.map((a) => (
              <li key={a.id}><span className="grow"><span className="row-title">{a.title}</span><span className="sub">{a.detail} · <LocalTime iso={a.at} style="date" /></span></span>
                <span className="display act-amount">{formatAmount(BigInt(a.amount) < 0n ? -BigInt(a.amount) : BigInt(a.amount), a.asset)}</span><span className="stamp">{a.status === "paid" ? "Paid" : a.status === "held" ? "Held" : a.status === "waiting" ? "Waiting" : "Returned"}</span></li>
            ))}</ul>
          )}
        </section>
        <Link href="/pocket" className="btn second plain">Open my pocket</Link>
      </main>
      <CreatorNav current="money" handle={user.handle} />
    </div>
  );
}
