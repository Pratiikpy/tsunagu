import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { redirect } from "next/navigation";
import { and, countDistinct, eq, gte, inArray, sql, sum } from "drizzle-orm";
import { ASSET_INFO, assetOf, formatAmount, formatTotals, sumByAsset, totalIn, totalsEntries, type AssetId } from "@tsunagu/core";
import { blocks, campaigns, pageVisits, paymentRequests } from "@tsunagu/db";
import { purposeLabel } from "@/lib/purposes";
import { currentUser, db } from "@/lib/server";
import { sourceName } from "@/lib/visits";
import { CreatorNav } from "../../_ui/CreatorNav";
import { EditHeader } from "../../_ui/Scene";
import { LocalPrice } from "../../_ui/LocalPrice";

export const metadata: Metadata = { title: "Stats" };

const WEEK_MS = 7 * 86_400_000;
const WEEKS = 8;
const DAY_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Monday 00:00 UTC of the week containing `t`. */
function weekStart(t: number): number {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

/** The creator's stats (design board C_Stats): what each block earned, by week, orders, refunds, visits. */
export default async function StatsPage() {
  const user = await currentUser();
  if (!user?.handle) redirect("/signin");
  const now = Date.now();
  const thisWeek = weekStart(now);
  const fromWeek = new Date(thisWeek - (WEEKS - 1) * WEEK_MS);
  const monthStart = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1));
  const received = and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "paid"));

  const [byKind, byWeek, orders, refunded, refundedPeople, visits, payers] = await Promise.all([
    db.select({ purpose: paymentRequests.purpose, assetId: paymentRequests.assetId, total: sum(paymentRequests.assetAmount) }).from(paymentRequests).where(received).groupBy(paymentRequests.purpose, paymentRequests.assetId),
    db.select({ week: sql<string>`(extract(epoch from date_trunc('week', ${paymentRequests.updatedAt} at time zone 'UTC')) * 1000)::bigint`, assetId: paymentRequests.assetId, total: sum(paymentRequests.assetAmount) })
      .from(paymentRequests).where(and(received, gte(paymentRequests.updatedAt, fromWeek))).groupBy(sql`1`, paymentRequests.assetId),
    db.select({ status: campaigns.status, n: sql<number>`count(*)::int` }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
      .where(and(eq(blocks.userId, user.id), inArray(campaigns.kind, ["group_order", "goal"]))).groupBy(campaigns.status),
    db.select({ assetId: paymentRequests.assetId, total: sum(paymentRequests.assetAmount) }).from(paymentRequests)
      .where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "refunded"), eq(paymentRequests.kind, "hold"))).groupBy(paymentRequests.assetId),
    db.select({ people: countDistinct(paymentRequests.payerUserId) }).from(paymentRequests)
      .where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "refunded"), eq(paymentRequests.kind, "hold"))),
    db.select({ source: pageVisits.source, n: sum(pageVisits.visits) }).from(pageVisits)
      .where(and(eq(pageVisits.userId, user.id), gte(pageVisits.day, monthStart.toISOString().slice(0, 10)))).groupBy(pageVisits.source),
    db.select({ n: countDistinct(paymentRequests.payerUserId) }).from(paymentRequests).where(and(received, gte(paymentRequests.updatedAt, monthStart))),
  ]);

  // Every figure is per asset: RUSD is never added to CKB, so a block that earned in both gets a row for each.
  const kinds = byKind.map((k) => ({ label: purposeLabel(k.purpose), asset: assetOf(k.assetId), total: BigInt(k.total ?? "0") })).filter((k) => k.total > 0n)
    .sort((a, b) => (a.asset !== b.asset ? (a.asset === "ckb" ? -1 : 1) : b.total > a.total ? 1 : -1));
  const earned = sumByAsset(kinds.map((k) => ({ assetId: k.asset, amount: k.total })));
  const weekly = Array.from({ length: WEEKS }, (_, i) => {
    const start = thisWeek - (WEEKS - 1 - i) * WEEK_MS;
    const rows = byWeek.filter((w) => Number(w.week) === start);
    return { start, totals: sumByAsset(rows.map((w) => ({ assetId: w.assetId, amount: BigInt(w.total ?? "0") }))) };
  });
  const weeklyAssets = totalsEntries(sumByAsset(weekly.flatMap((w) => totalsEntries(w.totals).map(([asset, amount]) => ({ assetId: asset, amount }))))).map(([asset]) => asset);
  const charts: Array<{ asset: AssetId; weeks: Array<{ start: number; total: bigint }>; peak: bigint }> = (weeklyAssets.length ? weeklyAssets : (["ckb"] as AssetId[])).map((asset) => {
    const weeks = weekly.map((w) => ({ start: w.start, total: totalIn(w.totals, asset) }));
    return { asset, weeks, peak: weeks.reduce((m, w) => (w.total > m ? w.total : m), 0n) };
  });
  const count = (statuses: string[]) => orders.filter((o) => statuses.includes(o.status)).reduce((s, o) => s + o.n, 0);
  const filled = count(["complete", "partial", "settling"]);
  const finished = filled + count(["refunded"]);
  const back = sumByAsset(refunded.map((r) => ({ assetId: r.assetId, amount: BigInt(r.total ?? "0") })));
  const people = Number(refundedPeople[0]?.people ?? 0);
  const sources = visits.map((v) => ({ source: v.source, n: Number(v.n ?? 0) })).sort((a, b) => b.n - a.n);
  const visitTotal = sources.reduce((s, v) => s + v.n, 0);
  const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(monthStart);

  return (
    <div className="phone wide">
      <EditHeader beside art="/art/boardcstats-1.svg" bg="var(--yuzu-light)" back={{ href: "/money", label: "Back to Money" }} title="Stats" jp="きろく" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }} data-testid="stats">

        <section className="card" aria-labelledby="by-block" style={{ gap: 8 }} data-testid="stats-by-block">
          <h2 id="by-block" className="label" style={{ margin: 0 }}>Earned by block</h2>
          <div className="display" style={{ fontSize: 26 }}>{formatTotals(earned)} {totalsEntries(earned).map(([asset, amount]) => <LocalPrice key={asset} shannons={amount} asset={asset} />)}</div>
          {kinds.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nothing paid yet. Share your page to get your first treat.</p> : (
            <ul className="stat-bars">
              {kinds.map((k) => (
                <li key={`${k.label}-${k.asset}`}>
                  <span className="grow">{k.label}</span>
                  <strong>{formatAmount(k.total, k.asset)}</strong>
                  <span className="bar" aria-hidden="true"><span style={{ width: `${Number((k.total * 100n) / (totalIn(earned, k.asset) || 1n))}%` }} /></span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="by-week" style={{ gap: 8 }} data-testid="stats-by-week">
          <h2 id="by-week" className="label" style={{ margin: 0 }}>Earned by week</h2>
          <span className="sub">This week so far: {formatTotals(weekly.at(-1)?.totals ?? {})}</span>
          {charts.map((chart) => (
            <Fragment key={chart.asset}>
            {charts.length > 1 && <span className="label">{ASSET_INFO[chart.asset].symbol}</span>}
            <div className="week-chart" role="img" aria-label={`Earnings in ${ASSET_INFO[chart.asset].symbol} over the last ${WEEKS} weeks: ${chart.weeks.map((w) => `${DAY_FMT.format(w.start)} ${formatAmount(w.total, chart.asset)}`).join(", ")}`}>
              {chart.weeks.map((w) => (
                <span key={w.start} className="week-col">
                  <span className="week-bar" style={{ height: `${chart.peak > 0n ? Math.max(4, Number((w.total * 100n) / chart.peak)) : 4}%` }} />
                  <span className="week-label">{DAY_FMT.format(w.start)}</span>
                </span>
              ))}
            </div>
            </Fragment>
          ))}
        </section>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <section className="card" style={{ gap: 4 }} data-testid="stats-orders">
            <span className="label">Group orders and goals filled</span>
            <strong className="display" style={{ fontSize: 22 }}>{filled} of {finished}</strong>
            <span className="sub">{finished > 0 ? `${Math.round((filled * 100) / finished)}% fill rate` : "None finished yet"}</span>
          </section>
          <section className="card" style={{ gap: 4 }} data-testid="stats-refunded">
            <span className="label">Money refunded</span>
            <strong className="display" style={{ fontSize: 22 }}>{formatTotals(back)}</strong>
            <span className="sub">{people > 0 ? `Back to ${people} ${people === 1 ? "person" : "people"} by itself. The promise works.` : "Nothing needed returning."}</span>
          </section>
        </div>

        <section className="card" aria-labelledby="visits" style={{ gap: 6 }} data-testid="stats-visits">
          <h2 id="visits" className="label" style={{ margin: 0 }}>{visitTotal.toLocaleString("en-GB")} page {visitTotal === 1 ? "visit" : "visits"} in {monthName}</h2>
          <span className="sub">{Number(payers[0]?.n ?? 0)} {Number(payers[0]?.n ?? 0) === 1 ? "person" : "people"} paid you this month{sources.length > 0 ? ` · most came from ${sources.slice(0, 2).map((s) => sourceName(s.source)).join(" and ")}` : ""}</span>
          <Link href="/home/supporters" className="see-all" data-testid="stats-supporters">See who supports you</Link>
          {sources.length > 0 && (
            <ul className="stat-bars">
              {sources.slice(0, 5).map((s) => (
                <li key={s.source}><span className="grow">{sourceName(s.source)}</span><strong>{s.n}</strong><span className="bar" aria-hidden="true"><span style={{ width: `${Math.round((s.n * 100) / visitTotal)}%` }} /></span></li>
              ))}
            </ul>
          )}
          <span className="sub">Counted without cookies or anything about visitors: only the day and the site they came from.</span>
        </section>
      </main>
      <CreatorNav current="money" handle={user.handle} />
    </div>
  );
}
