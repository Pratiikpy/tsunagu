import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EARNING_KINDS, earningsByMonth, formatBalance, formatTotals, HELD_LABEL, isZeroTotals, lastMonths, monthKey, monthRange, splitByKind, WAITING_LABEL } from "@tsunagu/core";
import { earningsBetween, heldFor, incomingPayments, moneyOrders, returnedBetween, waitingFor } from "@/lib/money";
import { waitingFor as hubWaiting } from "@/lib/waiting";
import { currentUser } from "@/lib/server";
import { savedZoneOf } from "@/lib/time-zone";
import { ICONS as MONEY } from "../_boards/V3Money";
import { ICONS as DM } from "../_boards/S_DeskMoney";
import { avatarArt } from "../_ui/CreatorAvatar";
import { CreatorNav } from "../_ui/CreatorNav";
import { KIND_ICON } from "../_ui/kindIcons";
import { Svg } from "../_ui/Svg";
import { TotalsText } from "../_ui/TotalsText";
import { WaitingAlert } from "../_ui/WaitingAlert";
import { Donut, KindLegend, LatestList, longMonth, MonthChart, OrderCards, OrdersTable, SplitBars } from "./MoneyParts";
import { ExportLink } from "./ExportLink";
import { EmptyState } from "../_ui/EmptyState";
import { MonthPicker } from "./MonthPicker";
import { durationText } from "./waiting/time";
import "./money.css";
import { pocketSnapshot } from "@/lib/pocket-snapshot";
import { LocalPrice } from "../_ui/LocalPrice";

export const metadata: Metadata = { title: "Money" };

/** Months a creator can look back on, and how many the chart shows. */
const PICKABLE_MONTHS = 12;
const CHART_MONTHS = 6;
const LATEST_SHORT = 5;
const LATEST_ALL = 60;
const ORDERS_SHORT = 6;
const ORDERS_ALL = 200;

type Search = Promise<{ month?: string; latest?: string; orders?: string }>;

/**
 * "within 2 days 18 h": how long until the first waiting payment goes back, rounded down and in the
 * accept screen's own words, so Money never promises more time than is left (QA area F, E2).
 */
function within(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 60_000) return "within a minute";
  return `within ${durationText(ms)}`;
}

/** "ren, kei and nao" / "ren, kei and 3 others". */
function names(list: ReadonlyArray<{ name: string }>, people: number): string {
  const shown = list.map((p) => p.name);
  if (people > shown.length) return `${shown.slice(0, 2).join(", ")} and ${people - 2} others`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : (shown[0] ?? "the people who sent them");
}

/**
 * The creator's money (boards V3Money on a phone, S_DeskMoney on a desktop): what waits for her,
 * what she earned by kind and by month, her group orders, and the newest payments. Every figure is
 * per asset; CKB and RUSD are never added together.
 */
export default async function MoneyPage({ searchParams }: { searchParams: Search }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const q = await searchParams;
  const now = new Date();
  // Months are cut where she lives, not in UTC (QA area F, finding 4).
  const zone = await savedZoneOf(user.id);
  const current = monthKey(now, zone);
  const pickable = lastMonths(now, PICKABLE_MONTHS, zone);
  const month = q.month && pickable.includes(q.month) ? q.month : current;
  const range = monthRange(month, zone);
  if (!range) redirect("/money");
  const chartMonths = lastMonths(range.start, CHART_MONTHS, zone);
  const firstChartMonth = chartMonths[0] ?? month;
  const chartFrom = monthRange(firstChartMonth, zone)?.start ?? range.start;
  const allLatest = q.latest === "all";
  const allOrders = q.orders === "all";

  const [paid, waiting, atHub, held, { totals: back }, latest, orders] = await Promise.all([
    // What she earned: what reached her less collaborators' split shares, as on Home and Stats.
    earningsBetween(user.id, chartFrom, range.end),
    waitingFor(user.id),
    // When each waiting payment goes back is the hub's own deadline for it, as on the accept screen.
    hubWaiting(user.id, { reconcile: false }),
    heldFor(user.id),
    returnedBetween(user.id, range.start, range.end),
    incomingPayments(user.id, allLatest ? LATEST_ALL : LATEST_SHORT + 1),
    moneyOrders(user.id, allOrders ? ORDERS_ALL : ORDERS_SHORT),
  ]);
  const returns = atHub.map((w) => w.returnsAt).filter((t): t is string => t !== null).sort();
  const firstReturn = returns[0] ?? null;
  const inMonth = paid.filter((r) => r.at >= range.start && r.at < range.end);
  const splits = splitByKind(inMonth);
  const earned = Object.fromEntries(splits.map((s) => [s.asset, s.total]));
  const charts = earningsByMonth(paid, chartMonths, zone);
  const kindsShown = EARNING_KINDS.filter((k) => charts.some((c) => c.months.some((m) => m.parts.some((p) => p.kind === k))));
  const shortLatest = allLatest ? latest : latest.slice(0, LATEST_SHORT);
  const moreLatest = !allLatest && latest.length > LATEST_SHORT;
  const monthName = longMonth(month);
  const shortName = monthName.slice(0, 3);
  const isCurrent = month === current;
  const pickerMonths = pickable.map((m) => ({ value: m, label: `${longMonth(m)} ${m.slice(0, 4)}` }));
  const linkWith = (key: "latest" | "orders", on: boolean) => {
    const p = new URLSearchParams();
    if (q.month && q.month !== current) p.set("month", month);
    if (key === "latest" ? on : allLatest) p.set("latest", "all");
    if (key === "orders" ? on : allOrders) p.set("orders", "all");
    const s = p.toString();
    return s ? `/money?${s}` : "/money";
  };

  const lastKnown = (await pocketSnapshot(user.id)).lastKnown;
  const pocketCkb = lastKnown?.ckb ? { spendable: BigInt(lastKnown.ckb.spendable), held: BigInt(lastKnown.ckb.held) } : null;
  return (
    <div className="phone wide money-page">
      <header className="money-scene">
        <img className="m-phone-art" src="/art/boardv3money-1.svg" alt="" />
        <span className="m-desk-pattern"><Svg svg={DM[5]} /></span>
        <div className="money-title"><h1 className="display">Money</h1><span lang="ja">おかね</span></div>
        <div className="m-head-right">
          <MonthPicker months={pickerMonths} selected={month} />
          <img className="m-desk-art" src="/art/s_deskmoney-1.svg" alt="" width={140} height={80} />
        </div>
      </header>

      <main className="pocket-body money-body">
        {/* Money going back soon (C_Expiring), with the action that keeps each; the waiting card below is V3Money's. */}
        <div className="m-top">
        <WaitingAlert userId={user.id} onlyGoingBackSoon />
        {waiting.count > 0 && (
          <section aria-labelledby="waiting-title" className="m-waiting" data-testid="money-waiting">
            <span className="m-bell"><Svg svg={DM[6]} /></span>
            <div className="m-waiting-text">
              <h2 id="waiting-title">{waiting.count} {waiting.count === 1 ? "payment is" : "payments are"} waiting for you</h2>
              <p>{firstReturn ? `Accept ${within(firstReturn)}` : "Accept before the network's time runs out"} or {waiting.count === 1 ? "it goes" : "they go"} back to {names(waiting.payers, waiting.people)}. Opening your pocket accepts {waiting.count === 1 ? "it" : waiting.count === 2 ? "both" : "them all"} at once.</p>
            </div>
            <span className="m-faces" aria-hidden="true">{waiting.payers.map((p, i) => <span key={i} className={`m-face avatar-${p.avatar}`}><Svg svg={avatarArt(p.avatar)} /></span>)}</span>
            <Link href="/money/waiting" className="btn m-accept press"><Svg svg={DM[10]} />Accept {formatTotals(waiting.totals)}</Link>
          </section>
        )}
        {/* Earnings are not the balance: say what is in her pocket and what is held, in a sentence, with the way out (creator audit P2-14). */}
        {pocketCkb !== null && (
          <section className="m-pocket-line" data-testid="money-pocket-line" aria-label="Your pocket">
            <p>
              <strong>{formatBalance(pocketCkb.spendable, "ckb")}</strong> <LocalPrice shannons={pocketCkb.spendable} /> is in your pocket, yours to spend or take out
              {pocketCkb.held > 0n ? <>; {formatBalance(pocketCkb.held, "ckb")} more is held for orders and questions and becomes yours as each finishes.</> : "."}
              <span className="sub"> As the hub last saw it.</span>
            </p>
            <span className="m-pocket-links"><Link href="/pocket" className="see-all">My pocket</Link><Link href="/pocket/out" className="see-all">Take money out</Link></span>
          </section>
        )}
        </div>

        <section aria-labelledby="earned-title" className="m-earned m-phone">
          <div className="kv"><h2 id="earned-title">{isCurrent ? "Earned this month" : `Earned in ${monthName}`}</h2><span className="sub">{monthName}</span></div>
          {splits.length > 0 ? <SplitBars splits={splits} /> : (
            <>
              <span className="display m-big" data-testid="money-earned">0 CKB</span>
              <p className="sub" style={{ margin: 0 }}>{isCurrent ? "Paid treats, orders and sales this month add up here." : `Nothing was paid to you in ${monthName}.`}</p>
            </>
          )}
          {splits.length > 0 && <span className="sr-only" data-testid="money-earned">{formatTotals(earned)}</span>}
        </section>

        <section aria-labelledby="chart-title" className="card m-chart-card m-desk">
          <div className="m-card-head"><h2 id="chart-title" className="display">Earned by month</h2>{kindsShown.length > 0 && <KindLegend kinds={kindsShown} />}</div>
          {charts.length === 0 ? (
            <EmptyState cast="coins" title="No earnings yet" line={`Nothing paid to you from ${longMonth(firstChartMonth)} to ${monthName} yet. Treats, orders and sales show here month by month.`}
              action={{ href: `/${user.handle}`, label: "Open my page to share it" }} />
          ) : charts.map((c) => (
            <div key={c.asset} className="m-chart-wrap">
              {charts.length > 1 && <span className="label">{c.asset === "ckb" ? "In CKB" : "In RUSD"}</span>}
              <MonthChart chart={c} selected={month} current={current} />
            </div>
          ))}
        </section>

        <section aria-labelledby="month-title" className="card m-month-card m-desk">
          <h2 id="month-title" className="display">{isCurrent ? `${monthName} so far` : monthName}</h2>
          <div className="m-month-body">
            <div className="m-donuts">
              {splits.length > 0 ? splits.map((s) => <Donut key={s.asset} split={s} month={month} />) : (
                <div className="m-donut empty"><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx={80} cy={80} r={62} fill="none" stroke="#2E2430" strokeWidth={30} /><circle cx={80} cy={80} r={62} fill="none" stroke="#FBF6EE" strokeWidth={26} /><circle cx={80} cy={80} r={47} fill="#FFFFFF" stroke="#2E2430" strokeWidth={2} /></svg>
                  <span className="m-donut-mid"><span>{monthName}</span><strong className="display">0 CKB</strong></span></div>
              )}
            </div>
            <dl className="m-figures">
              <div className="paid"><dt>Paid to you</dt><dd className="display"><TotalsText totals={earned} stacked /></dd></div>
              {/* The same words and the same figure as the pocket: what reaches her, with what fans put in beside it (QA area F, finding 3). */}
              <div className="held" data-testid="money-held"><dt>{HELD_LABEL}{!isZeroTotals(held.putIn) && <span className="m-fig-sub">Fans put in {formatTotals(held.putIn)}</span>}</dt>
                <dd className="display"><TotalsText totals={held.reaches} stacked /></dd></div>
              <div className="wait"><dt>{WAITING_LABEL}</dt><dd className="display"><TotalsText totals={waiting.totals} stacked /></dd></div>
              <div><dt>Came back to fans in {shortName}</dt><dd className="display"><TotalsText totals={back} stacked /></dd></div>
            </dl>
          </div>
        </section>

        <section aria-labelledby="orders-title" className="m-orders">
          <div className="m-card-head">
            <h2 id="orders-title" className="display">Group orders</h2>
            <span className="m-head-actions">
              <Link href="/home/orders/new" className="btn second plain m-small press"><Svg svg={DM[12]} />New group order</Link>
              {/* It exports every payment, not only orders, and says so (QA area F, E7). */}
              <ExportLink className="btn second plain m-small press m-desk-inline"><Svg svg={DM[13]} />Export all payments</ExportLink>
            </span>
          </div>
          {orders.orders.length === 0 ? (
            <p className="m-empty">No group orders or goals yet. Start one and everyone is charged only if enough people join.</p>
          ) : (
            <>
              <div className="m-phone"><OrderCards orders={orders.orders} /></div>
              <div className="m-desk m-table-wrap"><OrdersTable orders={orders.orders} /></div>
              {orders.total > orders.orders.length && <Link href={linkWith("orders", true)} className="see-all" scroll={false}>See all {orders.total}</Link>}
              {allOrders && orders.total > ORDERS_SHORT && <Link href={linkWith("orders", false)} className="see-all" scroll={false}>Show fewer</Link>}
            </>
          )}
        </section>

        <section aria-labelledby="latest-title" className="m-latest-card">
          <div className="kv"><h2 id="latest-title">Latest</h2>{moreLatest && <Link href={linkWith("latest", true)} className="see-all" scroll={false} data-testid="money-see-all">See all</Link>}
            {allLatest && <Link href={linkWith("latest", false)} className="see-all" scroll={false}>Show fewer</Link>}</div>
          {shortLatest.length === 0 ? <p className="sub" style={{ margin: 0 }}>Payments to you show up here.</p> : <LatestList rows={shortLatest} icons={KIND_ICON} />}
        </section>

        <nav aria-label="Selling tools" className="m-tools">
          <Link href="/home/invoices" className="btn second plain" data-testid="money-invoices">Invoices</Link>
          <Link href="/home/shop-orders" className="btn second plain">Orders to send</Link>
          <Link href="/home/stats" className="btn second plain" data-testid="money-stats">Stats</Link>
          <Link href="/pocket" className="btn second plain">Open my pocket</Link>
          {/* A file download, not a page: a plain link (prefetching a CSV would waste a query). */}
          <ExportLink className="see-all" testId="money-export">Download all payments (CSV, for your records)</ExportLink>
        </nav>
        {isZeroTotals(held.reaches) && isZeroTotals(earned) && waiting.count === 0 && latest.length === 0 && (
          <div className="note-row m-start" style={{ background: "var(--fuji-light)" }}>
            <Svg svg={MONEY[0]} />
            <p>Nothing has been paid to you yet. Share your page, and every treat, order and sale lands here, straight to your pocket.</p>
          </div>
        )}
      </main>
      <CreatorNav current="money" handle={user.handle} />
    </div>
  );
}
