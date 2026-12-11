import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_LIGHTNING_TTL_S, MAX_HOLD_DAYS } from "@tsunagu/core";
import { pocketSettings } from "@/lib/server";
import { LightningArt } from "../_landing/art/heroes";
import { SiteCards, SitePage, SiteSection, SiteSteps } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "Pay with Bitcoin Lightning (coming soon)",
  description: "Coming to the public test network: fans will tip, buy, unlock and pay bills from any Bitcoin Lightning wallet, with no CKB and no sign-up. What it does, what it costs, and where it runs today.",
};

/**
 * Paying with Lightning (PLAN 10.1, ADR-93 to 99, 104). Every sentence is what the code does: the
 * four instant checkouts (treat, shop, unlock, bill), sats at today's rate with the bridge fee
 * apart, no Tsunagu fee, refunds on expiry. It is proven on the dev chain only, so the page says
 * it is coming to testnet rather than live.
 */
export default function Lightning() {
  const hours = DEFAULT_LIGHTNING_TTL_S / 3600;
  const pct = pocketSettings.platformFeeBasisPoints / 100;
  return (
    <SitePage current="/lightning" kicker="Pay with Bitcoin" tate="いなずま" bg="var(--yuzu-light)" art={<LightningArt />}
      title="Soon, fans can pay you from any Bitcoin Lightning wallet"
      lede="Coming to the public test network. No CKB, no Tsunagu pocket and no sign-up for the person paying: they scan a QR code with the Lightning wallet they already have, and the payment reaches your pocket in seconds. It works end to end on our local test network today.">

      <SiteSection id="status" title="Where it runs today" tate="いま">
        <p className="site-note" data-testid="lightning-status"><strong>Coming to the public test network.</strong> Lightning payments are built and work end to end on our local test network, including the money going back to the fan&apos;s wallet when a payment expires. They come to Fiber&apos;s public test network once its Bitcoin bridge is set up there; until then the option doesn&apos;t appear on pages.</p>
      </SiteSection>

      <SiteSection id="what" title="What fans can pay for with Lightning"
        intro="Lightning is for payments that land straight away.">
        <SiteCards pairs items={[
          { title: "Tips", mark: "応", bg: "var(--fuji-light)", body: "Any amount on your tip jar, with a note." },
          { title: "Shop items", mark: "売", bg: "var(--sakura-light)", body: "Physical items with stock, meet-up or courier." },
          { title: "Unlocks", mark: "鍵", bg: "var(--matcha-light)", body: "The file opens in the fan's browser the moment the payment lands, with no account." },
          { title: "Bills", mark: "請", bg: "var(--drop)", body: "An invoice you sent a client, paid once." },
        ]} />
        <p className="site-note"><strong>Not for money that waits.</strong> Group orders, goals, questions, commissions and bookings hold money until something happens, for up to {MAX_HOLD_DAYS} days. A Lightning payment can only be held for about a day, so those are paid from a pocket. Memberships and chapters are paid from a pocket too. <Link href="/how-it-works#waits">How money waits</Link>.</p>
      </SiteSection>

      <SiteSection id="steps" title="How a Lightning payment goes" tate="ながれ">
        <SiteSteps steps={[
          { title: "The fan picks Pay with Lightning", body: `The price is shown in sats at today's Bitcoin rate, with the bridge fee on its own line, before they pay. The invoice lasts ${hours === 1 ? "an hour" : `${hours} hours`}.` },
          { title: "They scan it with any Lightning wallet", body: "Fiber's Cross-Chain Hub swaps the payment onto the Fiber Network in one step: either you are paid, or the fan's wallet keeps the money." },
          { title: "It lands in your pocket as Bitcoin", body: "It arrives as wrapped Bitcoin (wBTC) beside your CKB, counted in sats, and both of you get a receipt. If you're away, it waits for you; if you aren't back before it expires, the fan's wallet gets all of it back automatically." },
        ]} />
      </SiteSection>

      <SiteSection id="creators" title="For you, the creator">
        <SiteCards items={[
          { title: "Turn it on once", mark: "始", bg: "var(--yuzu-light)", body: "In your pocket, turn on Lightning payments. Your pocket opens a Bitcoin side with 1,000 sats of wBTC from your wallet, and Tsunagu's hub adds room for you to receive. It comes back when you take it out." },
          { title: "Take it out to Lightning", mark: "出", bg: "var(--matcha-light)", body: "Send your sats to an invoice from your own Lightning wallet. The bridge and network fees are shown before you send, and if the bridge can't pay, your wBTC comes back." },
          { title: `No ${pct}% fee`, mark: "零", bg: "var(--sakura-light)", body: <p>Tsunagu&apos;s usual fee doesn&apos;t apply to Lightning payments, and you receive the full price. The fan pays the bridge&apos;s fee for the swap, shown at checkout. <Link href="/fees#lightning">See fees</Link>.</p> },
        ]} />
      </SiteSection>
    </SitePage>
  );
}
