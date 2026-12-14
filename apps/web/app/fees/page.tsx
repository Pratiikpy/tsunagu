import type { Metadata } from "next";
import Link from "next/link";
import { MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";
import { pocketSettings } from "@/lib/server";
import { FeesArt } from "../_landing/art/heroes";
import { SitePage, SiteSection } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "Fees",
  description: "What it costs to get paid on Tsunagu: one small fee on each payment, no monthly fee, and the network costs of opening and closing a pocket.",
};

const CKB = 100_000_000n;

/** Fees: the rate comes from this deployment's settings, the minimum pocket from core (ADR-48). */
export default function Fees() {
  const pct = pocketSettings.platformFeeBasisPoints / 100;
  const minPocket = (MIN_POCKET_FUNDING_SHANNONS / CKB).toString();
  const example = (100 * (1 - pct / 100)).toFixed(2).replace(/\.00$/, "");
  return (
    <SitePage current="/fees" kicker="Fees" tate="りょうきん" art={<FeesArt />}
      title={`${pct}% when you're paid. Nothing else to sign up for.`}
      lede="No monthly plan, no card fees, no payout fees. Tsunagu takes a small share of each payment, and the network charges tiny amounts when a pocket opens or closes.">

      <SiteSection id="each" title="On each payment">
        <table className="site-table">
          <caption className="sr-only">Fees on each payment</caption>
          <tbody>
            <tr><th scope="row">Tsunagu fee</th><td>{pct}% of each payment, taken out of it. A 100 CKB sale reaches you as {example} CKB.</td></tr>
            <tr><th scope="row">Who pays it</th><td>It comes out of the price. Fans pay exactly the price they see.</td></tr>
            <tr><th scope="row">Money that waits</th><td>The fee is taken only if the deal happens. If held money is released, the payer keeps all of it.</td></tr>
            <tr><th scope="row">Prices in your own currency</th><td>Converted at that moment&apos;s rate when someone pays. No currency fee on top.</td></tr>
            <tr><th scope="row">Refunds</th><td>If you refund a sale, the buyer gets back everything they paid. Your pocket also pays the {pct}% routing fee on the way back, and Tsunagu&apos;s {pct}% on the sale isn&apos;t returned.</td></tr>
            <tr><th scope="row">Settling up with friends</th><td>The person paying adds the {pct}% on top, so the friend receives the whole amount owed.</td></tr>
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

      <SiteSection id="lightning" title="When fans pay with Bitcoin Lightning"
        intro="Lightning payments are coming to the public test network; they run today on our local test network.">
        <table className="site-table">
          <caption className="sr-only">Fees on Lightning payments</caption>
          <tbody>
            <tr><th scope="row">Tsunagu fee</th><td>None. The {pct}% fee doesn&apos;t apply to Lightning payments.</td></tr>
            <tr><th scope="row">Bridge fee</th><td>The Lightning bridge (Fiber&apos;s Cross-Chain Hub, run by Tsunagu next to its hub) charges a fee for the swap: a flat part plus a small share of the amount. Lightning is offered only where that fee is at most a fifth of what the fan pays; a smaller payment is made from a Tsunagu pocket instead. The fee is also kept under a set cap. The fan sees it at checkout on its own line, before paying, and you receive the full price.</td></tr>
            <tr><th scope="row">Taking it out to Lightning</th><td>The bridge fee and the network fee, both shown before you send.</td></tr>
          </tbody>
        </table>
        <p className="site-note">What Lightning can pay for, and how: <Link href="/lightning">Pay with Lightning</Link>.</p>
      </SiteSection>

      <SiteSection id="keepsakes" title="Keeping a receipt on chain">
        <table className="site-table">
          <caption className="sr-only">Cost of a keepsake</caption>
          <tbody>
            <tr><th scope="row">CKB set aside</th><td>About 300 CKB from your own wallet while you keep it. All of it comes back if you melt the keepsake.</td></tr>
            <tr><th scope="row">Network fee</th><td>A tiny fraction of a CKB for each step, paid to the network.</td></tr>
            <tr><th scope="row">Tsunagu fee</th><td>None.</td></tr>
          </tbody>
        </table>
        <p className="site-note">Keepsakes are optional and coming to the public test network. <Link href="/how-it-works#keepsakes">What a keepsake is</Link>.</p>
      </SiteSection>

      <SiteSection id="apps" title="When apps pay you">
        <div className="site-prose">
          <p>Apps and AI agents pay the same {pct}% on each request. It&apos;s the routing fee the app&apos;s own node offers, which Tsunagu&apos;s hub collects, so the app never pays more than the price you set. <Link href="/developers">Read the developer guide</Link>.</p>
        </div>
      </SiteSection>
    </SitePage>
  );
}
