import Link from "next/link";
import { ASSET_INFO, EARNING_KIND_COVERS, EARNING_KIND_LABEL, formatAmount, HELD_LABEL, shareOf, WAITING_LABEL, type AssetMonths, type EarningKind, type KindSplit } from "@tsunagu/core";
import type { IncomingRow, MoneyOrder, OrderPhase } from "@/lib/money";
import { ICONS as DM } from "../_boards/S_DeskMoney";
import { AmountBar } from "../_ui/AmountBar";
import { LocalTime } from "../_ui/LocalTime";
import { Svg } from "../_ui/Svg";
import { Thread } from "../_ui/Thread";
import { durationText } from "./waiting/time";
import { LocalPrice } from "../_ui/LocalPrice";

/** One colour per kind of earning, the same in the bar, the chart, the donut and every legend. */
export const KIND_COLOR: Readonly<Record<EarningKind, string>> = {
  orders: "var(--sakura)", treats: "var(--yuzu)", unlocks: "var(--fuji)", shop: "var(--matcha)",
  clubs: "var(--drop)", questions: "var(--kaki)", other: "var(--washi-deep)",
};

const MONTH_SHORT = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const MONTH_LONG = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });
export const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);
export const shortMonth = (month: string) => MONTH_SHORT.format(monthDate(month));
export const longMonth = (month: string) => MONTH_LONG.format(monthDate(month));

/** "Orders 35 CKB, Treats 5 CKB": a split read out in words, for screen readers. */
function spoken(split: KindSplit): string {
  return split.parts.map((p) => `${EARNING_KIND_LABEL[p.kind]} ${formatAmount(p.amount, split.asset)}`).join(", ");
}

/** The phone's earned-this-month bar: one bar per asset, split by kind (board V3Money). */
export function SplitBars({ splits }: { splits: readonly KindSplit[] }) {
  return (
    <div className="m-splits">
      {splits.map((split) => (
        <div key={split.asset} className="m-split" data-testid={`money-split-${split.asset}`}>
          <span className="display m-big">{formatAmount(split.total, split.asset)}</span>
          {/* Sats too: "280 sats" alone says nothing to someone who thinks in dollars (creator audit B-26). */}
          <span className="sub m-local"><LocalPrice shannons={split.total} asset={split.asset} /></span>
          <div className="m-bar" role="img" aria-label={spoken(split)}>
            {split.parts.map((p) => <span key={p.kind} style={{ width: `${shareOf(p.amount, split.total)}%`, background: KIND_COLOR[p.kind] }} />)}
          </div>
          <ul className="m-legend" aria-hidden="true">
            {split.parts.map((p) => <li key={p.kind} title={`From ${EARNING_KIND_COVERS[p.kind]}`}><span className="m-dot" style={{ background: KIND_COLOR[p.kind] }} />{EARNING_KIND_LABEL[p.kind]} {formatAmount(p.amount, split.asset)}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** A small round red seal for an order's state (boards V3Money, S_DeskMoney). */
const SEAL: Record<OrderPhase, { en: string; ja: string }> = {
  open: { en: "Open", ja: "受付中" }, full: { en: "Full", ja: "満員" }, settling: { en: "Charging", ja: "精算中" },
  paid: { en: "Paid", ja: "支払済" }, refunding: { en: "Returning", ja: "返金中" }, refunded: { en: "Returned", ja: "返金済" },
};
export function OrderSeal({ phase, tilt = -8 }: { phase: OrderPhase; tilt?: number }) {
  const s = SEAL[phase];
  return (
    <span className={`m-seal${s.en.length > 5 ? " long" : ""}`} style={{ transform: `rotate(${tilt}deg)` }}>
      <span className="display">{s.en}</span><span lang="ja">{s.ja}</span>
    </span>
  );
}

/** "closes in 2 days 18 h": rounded down, never more time than is left (QA area F, E2). */
function daysLeft(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return "closing now";
  return `closes in ${durationText(ms)}`;
}

/** What an order's money is doing, in one line (phone card). */
function orderLine(o: MoneyOrder): string {
  const price = formatAmount(BigInt(o.unitPrice), o.asset);
  const people = o.held + o.paid;
  switch (o.phase) {
    case "open": return `${formatAmount(BigInt(o.heldAmount), o.asset)} held by fans · ${daysLeft(o.deadline)}`;
    case "full": return `${formatAmount(BigInt(o.heldAmount), o.asset)} held by fans · full, confirm to charge everyone`;
    case "settling": return `Charging ${people} ${people === 1 ? "person" : "people"} · ${formatAmount(BigInt(o.paidAmount), o.asset)} in so far`;
    case "paid": return o.kind === "goal"
      ? `${o.paid} supporter${o.paid === 1 ? "" : "s"} · ${formatAmount(BigInt(o.paidAmount), o.asset)} to you`
      : `${o.paid} × ${price} · ${formatAmount(BigInt(o.paidAmount), o.asset)} to you · everyone charged`;
    case "refunding": return `Closed short · money going back to ${o.held} ${o.held === 1 ? "person" : "people"}`;
    case "refunded": return `Closed · ${formatAmount(BigInt(o.refundedAmount), o.asset)} went back to ${o.refunded} ${o.refunded === 1 ? "person" : "people"}`;
  }
}

function Progress({ o, compact }: { o: MoneyOrder; compact?: boolean }) {
  if (o.kind === "goal" && o.targetAmount) {
    const raised = BigInt(o.phase === "paid" ? o.paidAmount : o.phase === "refunded" ? o.refundedAmount : o.heldAmount);
    return <div className={compact ? "m-goal compact" : "m-goal"}><AmountBar held={raised} target={BigInt(o.targetAmount)} /></div>;
  }
  // A closed-short order shows the places that were linked before the thread was cut.
  const linked = o.phase === "refunded" ? o.refunded : o.held + o.paid;
  return (
    <span className={compact ? "m-thread compact" : "m-thread"}>
      <Thread joined={linked} target={o.target} ending={o.phase === "paid" ? "tied" : o.phase === "refunded" || o.phase === "refunding" ? "cut" : undefined} />
    </span>
  );
}

/** The phone's group-order card: each order with its thread and what its money is doing. */
export function OrderCards({ orders }: { orders: readonly MoneyOrder[] }) {
  return (
    <ul className="m-order-cards">
      {orders.map((o) => (
        <li key={o.id}>
          <Link href={`/home/orders/${o.id}`} className="m-order-card" data-testid="money-order">
            <span className="grow">
              <strong>{o.title}</strong>
              <Progress o={o} compact />
              <span className="sub">{orderLine(o)}</span>
            </span>
            <OrderSeal phase={o.phase} tilt={o.phase === "open" ? -8 : 8} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The desktop's group-order table (board S_DeskMoney). */
export function OrdersTable({ orders }: { orders: readonly MoneyOrder[] }) {
  return (
    <table className="m-table">
      <thead><tr><th scope="col">Order</th><th scope="col">Joined</th><th scope="col">Money</th><th scope="col">When</th><th scope="col" className="m-status-col">Status</th></tr></thead>
      <tbody>
        {orders.map((o) => {
          const price = formatAmount(BigInt(o.unitPrice), o.asset);
          const n = o.held + o.paid;
          const money = o.phase === "paid" ? `${formatAmount(BigInt(o.paidAmount), o.asset)} to you`
            : o.phase === "refunded" ? `${formatAmount(BigInt(o.refundedAmount), o.asset)} back`
            : o.phase === "settling" ? `${formatAmount(BigInt(o.paidAmount), o.asset)} in so far`
            : `${formatAmount(BigInt(o.heldAmount), o.asset)} held by fans`;
          const count = o.phase === "refunded" ? o.refunded : o.phase === "paid" ? o.paid : n;
          const detail = o.kind === "goal" ? `${count} supporter${count === 1 ? "" : "s"}` : `${count} × ${price}${o.phase === "paid" ? " · less 1%" : ""}`;
          const joined = o.kind === "goal" && o.targetAmount ? `of ${formatAmount(BigInt(o.targetAmount), o.asset)}` : `${o.phase === "refunded" ? o.refunded : n} of ${o.target}`;
          return (
            <tr key={o.id} data-testid="money-order-row">
              <td><div className="m-cell-order"><Svg svg={DM[14]} /><Link href={`/home/orders/${o.id}`}>{o.title}</Link>{o.kind === "goal" && <span className="pill">Goal</span>}</div></td>
              <td><div className="m-cell-joined"><Progress o={o} /><span className="sub">{joined}</span></div></td>
              <td><div className="m-cell-money"><strong>{money}</strong><span className="sub">{detail}</span></div></td>
              <td>{o.phase === "open" ? <>Closes <LocalTime iso={o.deadline} /></>
                : o.phase === "full" ? <>Full · confirm by <LocalTime iso={o.deadline} style="date" /></>
                : o.phase === "settling" ? "Charging everyone"
                : o.phase === "paid" ? <>Paid <LocalTime iso={o.changedAt} style="date" /></>
                : o.phase === "refunding" ? "Money going back"
                : <>Closed short <LocalTime iso={o.changedAt} style="date" /></>}</td>
              <td className="m-status-col"><OrderSeal phase={o.phase} tilt={-8} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Rounded steps for the chart's axis: 1, 2 or 5 times a power of ten, at least the peak. */
function niceCeil(units: number): number {
  if (units <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(units));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= units) return m * p;
  return 10 * p;
}
const compact = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: n < 10 ? 2 : 0 });

/** Earned by month, stacked by kind, for one asset (board S_DeskMoney). Drawn from the figures only. */
export function MonthChart({ chart, selected, current }: { chart: AssetMonths; selected: string; current: string }) {
  const W = 640, H = 250, left = 70, right = 12, top = 28, bottom = 32;
  const peakUnits = Number(chart.peak) / 1e8;
  const max = niceCeil(peakUnits);
  const plotH = H - top - bottom;
  const slot = (W - left - right) / chart.months.length;
  const barW = Math.min(52, slot * 0.5);
  const y = (units: number) => top + plotH - (units / max) * plotH;
  const sym = ASSET_INFO[chart.asset].symbol;
  const ticks = [0, max / 2, max];
  const label = `Earned in ${sym} by month: ${chart.months.map((m) => `${longMonth(m.month)} ${formatAmount(m.total, chart.asset)}`).join(", ")}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="m-chart">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke="#2E2430" strokeOpacity={t === 0 ? 1 : 0.12} strokeWidth={t === 0 ? 2 : 1.2} />
          <text x={left - 10} y={y(t) + 4} textAnchor="end" className="m-axis">{compact(t)} {sym}</text>
        </g>
      ))}
      {chart.months.map((m, i) => {
        const cx = left + slot * i + slot / 2;
        let acc = 0;
        const isSel = m.month === selected;
        return (
          <g key={m.month}>
            {m.parts.map((p) => {
              const u = Number(p.amount) / 1e8;
              const y0 = y(acc), y1 = y(acc + u);
              acc += u;
              return <rect key={p.kind} x={cx - barW / 2} y={y1} width={barW} height={Math.max(0, y0 - y1)} fill={KIND_COLOR[p.kind]} stroke="#2E2430" strokeWidth={2} />;
            })}
            {m.total > 0n && <text x={cx} y={y(acc) - 7} textAnchor="middle" className="m-bar-total">{formatAmount(m.total, chart.asset).replace(` ${sym}`, "")}</text>}
            <text x={cx} y={H - 8} textAnchor="middle" className={isSel ? "m-axis sel" : "m-axis"}>{shortMonth(m.month)}{m.month === current ? " (so far)" : ""}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** The month's earnings as a ring, split by kind, with the total in the middle (board S_DeskMoney). */
export function Donut({ split, month }: { split: KindSplit; month: string }) {
  const R = 62, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="m-donut">
      <svg viewBox="0 0 160 160" role="img" aria-label={`${longMonth(month)} by kind: ${split.parts.map((p) => `${EARNING_KIND_LABEL[p.kind]} ${Math.round(shareOf(p.amount, split.total))} percent`).join(", ")}`}>
        <circle cx={80} cy={80} r={R} fill="none" stroke="#2E2430" strokeWidth={30} />
        {split.parts.map((p) => {
          const len = (shareOf(p.amount, split.total) / 100) * C;
          const seg = <circle key={p.kind} cx={80} cy={80} r={R} fill="none" stroke={KIND_COLOR[p.kind]} strokeWidth={26} strokeDasharray={`${Math.max(0, len - (split.parts.length > 1 ? 2 : 0))} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)" />;
          offset += len;
          return seg;
        })}
        <circle cx={80} cy={80} r={47} fill="#FFFFFF" stroke="#2E2430" strokeWidth={2} />
      </svg>
      <span className="m-donut-mid"><span>{longMonth(month)}</span><strong className="display">{formatAmount(split.total, split.asset)}</strong></span>
    </div>
  );
}

/** The kinds in a chart's legend, once each, in the fixed order. */
export function KindLegend({ kinds }: { kinds: readonly EarningKind[] }) {
  return (
    <ul className="m-key" aria-label="Kinds of earning">
      {kinds.map((k) => <li key={k} title={`From ${EARNING_KIND_COVERS[k]}`}><span className="m-swatch" style={{ background: KIND_COLOR[k] }} />{EARNING_KIND_LABEL[k]}</li>)}
    </ul>
  );
}

const STATUS_WORD: Record<IncomingRow["status"], string> = { paid: "Paid", held: HELD_LABEL, waiting: WAITING_LABEL, refunded: "Went back" };

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) { const d = Math.floor(s / 86_400); return `${d} day${d === 1 ? "" : "s"} ago`; }
  return "";
}

/** The newest payments to the creator (board V3Money's "Latest"). */
export function LatestList({ rows, icons }: { rows: readonly IncomingRow[]; icons: Readonly<Record<EarningKind, string>> }) {
  return (
    <ul className="m-latest">
      {rows.map((r) => {
        const when = ago(r.at);
        return (
          <li key={r.id} className={r.status === "refunded" ? "back" : undefined}>
            <span className="m-tile" style={{ background: `color-mix(in srgb, ${KIND_COLOR[r.kind]} 45%, white)` }}><Svg svg={icons[r.kind]} /></span>
            <span className="grow">
              <span className="row-title">{r.receipt ? <Link href={`/r/${r.receipt}`}>{r.title}</Link> : r.title}{r.note ? `: “${r.note.length > 60 ? `${r.note.slice(0, 60)}…` : r.note}”` : ""}</span>
              <span className="sub">{STATUS_WORD[r.status]} · {when || <LocalTime iso={r.at} style="date" />}</span>
              {/* A split payment: what went on to collaborators, so the row adds up with "Paid to you" (QA area E, finding 7). */}
              {/* The amount is what she keeps, so paid rows add up to "Paid to you" (QA area F, finding 6). */}
              {r.shared && <span className="sub" data-testid="latest-shared">{formatAmount(BigInt(r.received), r.asset)} came in; {formatAmount(BigInt(r.shared), r.asset)} of it is your collaborators&apos; split share</span>}
            </span>
            <span className="display m-amount">{formatAmount(BigInt(r.amount), r.asset)}</span>
          </li>
        );
      })}
    </ul>
  );
}
