import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { redirect } from "next/navigation";
import { and, eq, gte, inArray, sql, sum } from "drizzle-orm";
import { addWeeksIn, ASSET_INFO, countsAsSupport, dayKeyIn, EARNING_KIND_LABEL, formatAmount, formatTotals, monthStartIn, splitByKind, sumByAsset, supporterRetention, totalIn, totalsEntries, weekStartIn, type AssetId } from "@tsunagu/core";
import { blocks, campaigns, pageVisits } from "@tsunagu/db";
import { earningsBetween, returnedBetween } from "@/lib/money";
import { supportPaymentsTo } from "@/lib/retention";
import { currentUser, db } from "@/lib/server";
import { savedZoneOf } from "@/lib/time-zone";
import { sourceName } from "@/lib/visits";
import { CreatorNav } from "../../_ui/CreatorNav";
import { EditHeader } from "../../_ui/Scene";
import { LocalPrice } from "../../_ui/LocalPrice";
import { ComingBack } from "./ComingBack";

export const metadata: Metadata = { title: "Stats" };

const WEEKS = 8;

/**
 * The creator's stats (design board C_Stats): what each kind of block earned, by week, orders,
 * refunds, visits. Weeks (Monday 00:00) and "this month" are cut in her saved zone (QA area F, finding 4).
 */
export default async function StatsPage() {
  const user = await currentUser();
  if (!user?.handle) redirect(await signInPath());
  const now = Date.now();
  const zone = await savedZoneOf(user.id);
  const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone });
  const thisWeek = weekStartIn(new Date(now), zone);
  const monthStart = monthStartIn(new Date(now), zone);
  const monthDay = dayKeyIn(monthStart, zone);

  const [earnings, orders, refunded, visits, support] = await Promise.all([
    // The same earnings as Home and Money: what reached her less collaborators' split shares.
    earningsBetween(user.id),
    db.select({ status: campaigns.status, n: sql<number>`count(*)::int` }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
      .where(and(eq(blocks.userId, user.id), inArray(campaigns.kind, ["group_order", "goal"]))).groupBy(campaigns.status),
    returnedBetween(user.id),
    db.select({ source: pageVisits.source, n: sum(pageVisits.visits) }).from(pageVisits)
      .where(and(eq(pageVisits.userId, user.id), gte(pageVisits.day, monthDay))).groupBy(pageVisits.source),
    supportPaymentsTo(user.id),
  ]);
  const retention = supporterRetention(support, { zone, now: new Date(now) });
  // The people who paid this month, counted the way "Who comes back" counts people (PLAN 10.3).
  const payersThisMonth = new Set(support.filter((p) => countsAsSupport(p) && p.at >= monthStart).map((p) => p.payerId)).size;

  // Every figure is per asset: RUSD is never added to CKB, so a kind that earned in both gets a row
  // for each. Kinds are Money's (unlocks and chapters are one kind), biggest first within an asset.
  const kinds = splitByKind(earnings).flatMap((s) => [...s.parts].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0))
    .map((p) => ({ label: EARNING_KIND_LABEL[p.kind], asset: s.asset, total: p.amount })));
  const earned = sumByAsset(kinds.map((k) => ({ assetId: k.asset, amount: k.total })));
  const weekly = Array.from({ length: WEEKS }, (_, i) => {
    // Calendar weeks in her zone (a week with a clock change is 167 or 169 hours long).
    const start = addWeeksIn(thisWeek, -(WEEKS - 1 - i), zone).getTime();
    const end = addWeeksIn(thisWeek, -(WEEKS - 2 - i), zone).getTime();
    const rows = earnings.filter((e) => e.at.getTime() >= start && e.at.getTime() < end);
    return { start, totals: sumByAsset(rows) };
  });
  const weeklyAssets = totalsEntries(sumByAsset(weekly.flatMap((w) => totalsEntries(w.totals).map(([asset, amount]) => ({ assetId: asset, amount }))))).map(([asset]) => asset);
  const charts: Array<{ asset: AssetId; weeks: Array<{ start: number; total: bigint }>; peak: bigint }> = (weeklyAssets.length ? weeklyAssets : (["ckb"] as AssetId[])).map((asset) => {
    const weeks = weekly.map((w) => ({ start: w.start, total: totalIn(w.totals, asset) }));
    return { asset, weeks, peak: weeks.reduce((m, w) => (w.total > m ? w.total : m), 0n) };
  });
  const count = (statuses: string[]) => orders.filter((o) => statuses.includes(o.status)).reduce((s, o) => s + o.n, 0);
  const filled = count(["complete", "partial", "settling"]);
  const finished = filled + count(["refunded"]);
  const back = refunded.totals;
  const people = refunded.people;
  const sources = visits.map((v) => ({ source: v.source, n: Number(v.n ?? 0) })).sort((a, b) => b.n - a.n);
  const visitTotal = sources.reduce((s, v) => s + v.n, 0);
  const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: zone }).format(monthStart);

  // Only an asset that earned something in these weeks gets a chart.
  const shownCharts = charts.filter((c) => c.weeks.some((w) => w.total > 0n));
  return (
    <div className="phone wide">
      <EditHeader beside art="/art/boardcstats-1.svg" bg="var(--yuzu-light)" back={{ href: "/money", label: "Back to Money" }} title="Stats" jp="きろく" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }} data-testid="stats">

        <section className="card" aria-labelledby="by-block" style={{ gap: 8 }} data-testid="stats-by-block">
          {/* Kinds of block (all tip jars are Treats), as Money splits them (QA area F, E8). */}
          <h2 id="by-block" className="label" style={{ margin: 0 }}>Earned by kind</h2>
          {/* Each asset with its own worth beside it: "70.38 CKB ≈ $0.13 · 4.95 RUSD ≈ $4.95". */}
          <div className="display stat-total" style={{ fontSize: 26 }} data-testid="stats-earned">
            {totalsEntries(earned).length === 0 ? formatTotals(earned) : totalsEntries(earned).map(([asset, amount], i, all) => (
              <span key={asset} className="stat-total-part">{formatAmount(amount, asset)}<LocalPrice shannons={amount} asset={asset} />{i < all.length - 1 && <span className="sep" aria-hidden="true">·</span>}</span>
            ))}
          </div>
          {kinds.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nothing paid yet. Share your page to get your first tip.</p> : (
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
          {/* Twelve empty columns said nothing: before the first payment, one line instead (creator audit B-23). */}
          {shownCharts.length === 0 && <span className="sub">Your first week&apos;s earnings will chart here.</span>}
          {shownCharts.map((chart) => (
            <Fragment key={chart.asset}>
            {shownCharts.length > 1 && <span className="label">{ASSET_INFO[chart.asset].symbol}</span>}
            <div className="week-chart" role="img" aria-label={`Earnings in ${ASSET_INFO[chart.asset].symbol} over the last ${WEEKS} weeks: ${chart.weeks.map((w) => `${dayFmt.format(w.start)} ${formatAmount(w.total, chart.asset)}`).join(", ")}`}>
              {chart.weeks.map((w) => (
                <span key={w.start} className="week-col">
                  {w.total > 0n
                    ? <span className="week-bar" style={{ height: `${Math.max(4, Number((w.total * 100n) / chart.peak))}%` }} />
                    : <span className="week-bar empty" />}
                  <span className="week-label">{dayFmt.format(w.start)}</span>
                </span>
              ))}
            </div>
            </Fragment>
          ))}
        </section>

        <ComingBack retention={retention} zone={zone} />

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <section className="card" style={{ gap: 4 }} data-testid="stats-orders">
            <span className="label">Group orders and goals filled</span>
            <strong className="display" style={{ fontSize: 22 }}>{filled} of {finished}</strong>
            <span className="sub">{finished > 0 ? `${Math.round((filled * 100) / finished)}% fill rate` : "None finished yet"}</span>
          </section>
          <section className="card" style={{ gap: 4 }} data-testid="stats-refunded">
            <span className="label">Came back to fans</span>
            <strong className="display" style={{ fontSize: 22 }}>{formatTotals(back)}</strong>
            <span className="sub">{people > 0 ? `Released back to ${people} ${people === 1 ? "person" : "people"}. The promise works.` : "Nothing needed returning."}</span>
          </section>
        </div>

        <section className="card" aria-labelledby="visits" style={{ gap: 6 }} data-testid="stats-visits">
          <h2 id="visits" className="label" style={{ margin: 0 }}>{visitTotal.toLocaleString("en-GB")} page {visitTotal === 1 ? "visit" : "visits"} in {monthName}</h2>
          <span className="sub">{payersThisMonth} {payersThisMonth === 1 ? "person" : "people"} paid you this month{sources.length > 0 ? ` · most came from ${sources.slice(0, 2).map((s) => sourceName(s.source)).join(" and ")}` : ""}</span>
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
