import type { Metadata } from "next";
import Link from "next/link";
import { MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";
import { pocketSettings } from "@/lib/server";
import { SitePage, SiteSection } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "Tsunagu fees",
  description: "What it costs to get paid on Tsunagu: one small fee on each payment, no monthly fee, and the network costs of opening and closing a pocket.",
};

const CKB = 100_000_000n;

/** Fees: the rate comes from this deployment's settings, the minimum pocket from core (ADR-48). */
export default function Fees() {
  const pct = pocketSettings.platformFeeBasisPoints / 100;
  const minPocket = (MIN_POCKET_FUNDING_SHANNONS / CKB).toString();
  const example = (100 * (1 - pct / 100)).toFixed(2).replace(/\.00$/, "");
  return (
    <SitePage current="/fees" kicker="Fees" tate="りょうきん"
      title={`${pct}% when you're paid. Nothing else to sign up for.`}
      lede="No monthly plan, no card fees, no payout fees. Tsunagu takes a small share of each payment, and the network charges tiny amounts when a pocket opens or closes.">

      <SiteSection id="each" title="On each payment">
        <table className="site-table">
          <caption className="sr-only">Fees on each payment</caption>
          <tbody>
            <tr><th scope="row">Tsunagu fee</th><td>{pct}% of each payment, taken out of it. A 100 CKB sale reaches you as {example} CKB.</td></tr>
            <tr><th scope="row">Who pays it</th><td>It comes out of the price. Fans pay exactly the price they see.</td></tr>
            <tr><th scope="row">Money that waits</th><td>The fee is taken only if the deal happens. If held money goes back, it goes back in full.</td></tr>
            <tr><th scope="row">Prices in your own currency</th><td>Converted at that moment&apos;s rate when someone pays. No currency fee on top.</td></tr>
            <tr><th scope="row">Split shares</th><td>Your collaborator&apos;s share comes out of what reached you, worked out to the smallest unit.</td></tr>
          </tbody>
        </table>
      </SiteSection>

      <SiteSection id="pocket" title="Opening and closing a pocket"
        intro="Your pocket lives on the Fiber Network. Putting money in and taking it out are ordinary CKB transactions.">
        <table className="site-table">
          <caption className="sr-only">Pocket costs</caption>
          <tbody>
            <tr><th scope="row">Opening a pocket</th><td>You move at least {minPocket} CKB from your wallet into it. It stays yours. Fiber keeps part of it aside while the pocket is open, and it comes back when you take everything out.</td></tr>
            <tr><th scope="row">Network fee</th><td>A small CKB transaction fee when the pocket opens and when you take money out, paid to the network, not to Tsunagu.</td></tr>
            <tr><th scope="row">Monthly or yearly fee</th><td>None.</td></tr>
            {pocketSettings.rusd && <tr><th scope="row">Holding RUSD</th><td>A pocket that holds RUSD sets a little CKB aside to cover its network fees. What isn&apos;t used comes back when you take your RUSD out.</td></tr>}
          </tbody>
        </table>
        <p className="site-note">See exactly what happens to the money on <Link href="/how-it-works">How it works</Link>.</p>
      </SiteSection>

      <SiteSection id="apps" title="When apps pay you">
        <div className="site-prose">
          <p>Apps and AI agents pay the same {pct}% on each request. It&apos;s charged as the network&apos;s routing fee, so an app&apos;s budget covers it and it never pays more than the price you set. <Link href="/developers">Read the developer guide</Link>.</p>
        </div>
      </SiteSection>
    </SitePage>
  );
}
