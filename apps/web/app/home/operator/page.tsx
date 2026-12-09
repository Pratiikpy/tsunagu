import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatBalance, guideFunnel, percent, totalsEntries, type AssetTotals, type WeekActivity } from "@tsunagu/core";
import { isOperator, operatorView } from "@/lib/retention";
import { currentUser } from "@/lib/server";
import { CreatorNav } from "../../_ui/CreatorNav";
import { EditHeader } from "../../_ui/Scene";
import { MarkTestAccount } from "./MarkTestAccount";

export const metadata: Metadata = { title: "Operator", robots: { index: false, follow: false } };

const weekFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "20 CKB · 5.05 RUSD": each asset on its own, rounded down to two decimals (ADR-41). */
function volumeText(totals: AssetTotals): string {
  const parts = totalsEntries(totals);
  return parts.length === 0 ? "0 CKB" : parts.map(([asset, amount]) => formatBalance(amount, asset)).join(" · ");
}

function kept(w: WeekActivity): string {
  return w.before === 0 ? "–" : `${w.kept} of ${w.before} · ${percent(w.rate)}`;
}

/**
 * Tsunagu-wide traction for the operator (PLAN 10.3): active creators, paying fans, week-on-week
 * retention, volume per asset and onboarding drop-off, with test accounts left out and counted.
 * Only ids in OPERATOR_USER_IDS see it; everyone else, signed in or not, gets the ordinary 404.
 */
export default async function OperatorPage() {
  const user = await currentUser();
  if (!isOperator(user?.id)) notFound();
  const view = await operatorView(new Date());
  const { funnel, excluded, guide } = view;
  const guideSteps = guideFunnel({ signedUp: funnel.signedUp, started: guide.started, wallet: guide.wallet, money: guide.money, pocket: guide.pocket });
  const GUIDE_LABEL: Record<string, string> = { signedUp: "Signed up", started: "Opened the guide", wallet: "Made a wallet", money: "Had enough CKB", pocket: "Opened a pocket" };
  const GUIDE_PROBLEMS: Record<string, number> = { wallet: guide.problems.wallet, money: guide.problems.money, pocket: guide.problems.pocket };
  const thisWeek = view.weeks.at(-1);
  const testTotal = excluded.accounts.suite + excluded.accounts.handle + excluded.accounts.operator;
  const steps = [
    { label: "Signed up", n: funnel.signedUp },
    { label: "Added something to their page", n: funnel.addedBlock },
    { label: "Opened a pocket", n: funnel.openedPocket },
    { label: "Received a first payment", n: funnel.received },
    { label: "Sent a first payment", n: funnel.sent },
  ];

  return (
    <div className="phone wide">
      <EditHeader art="/art/boardcinvoices-1.svg" bg="var(--yuzu-light)" back={{ href: "/home", label: "Back to Home" }} title="Operator" jp="うんえい" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }} data-testid="operator">

        <section className="card op-honest" aria-labelledby="op-honest" data-testid="op-excluded">
          <h2 id="op-honest" className="label" style={{ margin: 0 }}>Real accounts only</h2>
          <p className="sub" style={{ margin: 0 }}>
            {testTotal.toLocaleString("en-GB")} test {testTotal === 1 ? "account is" : "accounts are"} left out, and the {excluded.payments.toLocaleString("en-GB")} paid {excluded.payments === 1 ? "payment" : "payments"} that involved one.
            An account is a test account when the e2e or QA suites made it (they send a header on every request: {excluded.accounts.suite.toLocaleString("en-GB")}),
            when its handle is the suites&rsquo; stamp of the moment it was made ({excluded.accounts.handle.toLocaleString("en-GB")}),
            or when it was marked here by hand ({excluded.accounts.operator.toLocaleString("en-GB")}).
          </p>
          <p className="sub" style={{ margin: 0 }}>A payment counts when it was paid, from one real person to another, for something on a page: treats, orders, goals, shop, unlocks, chapters, clubs, questions and bills. Refunds, split shares, settle-ups and apps are left out. Weeks run Monday to Monday in UTC.</p>
        </section>

        <div className="op-figures">
          <section className="card" data-testid="op-fans"><span className="label">Paying fans</span><strong className="display">{view.payingFans.toLocaleString("en-GB")}</strong><span className="sub">{thisWeek?.fans.active ?? 0} this week</span></section>
          <section className="card" data-testid="op-creators"><span className="label">Creators paid</span><strong className="display">{view.paidCreators.toLocaleString("en-GB")}</strong><span className="sub">{thisWeek?.creators.active ?? 0} active this week</span></section>
          <section className="card" data-testid="op-payments"><span className="label">Payments</span><strong className="display">{view.payments.toLocaleString("en-GB")}</strong><span className="sub">all time</span></section>
          <section className="card" data-testid="op-volume"><span className="label">Volume</span><strong className="display op-volume">{volumeText(view.volume)}</strong><span className="sub">what fans put in, fee included</span></section>
        </div>

        <section className="card" aria-labelledby="op-weeks" data-testid="op-weeks">
          <h2 id="op-weeks" className="label" style={{ margin: 0 }}>Week on week</h2>
          <span className="sub">Back: how many of the week before&rsquo;s fans or creators were active again. Volume is rounded down to two decimals.</span>
          <div className="cohort-wrap">
            <table className="op-table">
              <thead>
                <tr><th scope="col">Week of</th><th scope="col">Fans</th><th scope="col">Back</th><th scope="col">Creators</th><th scope="col">Back</th><th scope="col">Volume</th></tr>
              </thead>
              <tbody>
                {view.weeks.map((w) => (
                  <tr key={w.week} data-week={w.week}>
                    <th scope="row">{weekFmt.format(new Date(`${w.week}T00:00:00Z`))}</th>
                    <td>{w.fans.active}</td>
                    <td>{kept(w.fans)}</td>
                    <td>{w.creators.active}</td>
                    <td>{kept(w.creators)}</td>
                    <td className="op-vol">{totalsEntries(w.volume).length === 0 ? "–" : totalsEntries(w.volume).map(([asset, amount]) => <span key={asset}>{formatBalance(amount, asset)}</span>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card" aria-labelledby="op-funnel" data-testid="op-funnel">
          <h2 id="op-funnel" className="label" style={{ margin: 0 }}>How far people get</h2>
          <ul className="stat-bars">
            {steps.map((s) => (
              <li key={s.label}>
                <span className="grow">{s.label}</span>
                <strong>{s.n.toLocaleString("en-GB")} · {percent(funnel.signedUp > 0 ? s.n / funnel.signedUp : null)}</strong>
                <span className="bar" aria-hidden="true"><span style={{ width: `${funnel.signedUp > 0 ? Math.round((s.n * 100) / funnel.signedUp) : 0}%` }} /></span>
              </li>
            ))}
          </ul>
          <span className="sub">Each step as a share of sign-ups. The guided start&rsquo;s own steps are below.</span>
        </section>

        <section className="card" aria-labelledby="op-guide" data-testid="op-guide">
          <h2 id="op-guide" className="label" style={{ margin: 0 }}>Getting started, step by step</h2>
          <span className="sub">The guided start for people with no crypto: make a wallet, get CKB, open the pocket. Each step against the one before it, with how many left there and how many hit a problem.</span>
          <ul className="stat-bars">
            {guideSteps.map((s) => (
              <li key={s.key} data-step={s.key}>
                <span className="grow">{GUIDE_LABEL[s.key]}</span>
                <strong>{s.n.toLocaleString("en-GB")}{s.fromPrevious === null ? "" : ` · ${percent(s.fromPrevious)} of the step before`}</strong>
                <span className="bar" aria-hidden="true"><span style={{ width: `${funnel.signedUp > 0 ? Math.round((s.n * 100) / funnel.signedUp) : 0}%` }} /></span>
                {s.key !== "signedUp" && (
                  <span className="sub" style={{ gridColumn: "1 / -1" }} data-testid={`op-guide-${s.key}`}>
                    {s.lost.toLocaleString("en-GB")} stopped here{(GUIDE_PROBLEMS[s.key] ?? 0) > 0 ? ` · ${(GUIDE_PROBLEMS[s.key] ?? 0).toLocaleString("en-GB")} hit a problem` : ""}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <span className="sub">&ldquo;Opened a pocket&rdquo; here counts pockets the guide saw open; the list above counts every pocket.</span>
        </section>

        <section className="card" aria-labelledby="op-mark-title">
          <h2 id="op-mark-title" className="label" style={{ margin: 0 }}>Mark a test account</h2>
          <span className="sub">For accounts made by hand to try things out. Marking only leaves the account out of these numbers; nothing changes for its owner.</span>
          <MarkTestAccount />
        </section>
      </main>
      {user?.handle && <CreatorNav current="home" handle={user.handle} />}
    </div>
  );
}
