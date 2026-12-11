import type { Metadata } from "next";
import Link from "next/link";
import { MAX_HOLD_DAYS, MAX_TLC_EXPIRY_LIMIT_MS } from "@tsunagu/core";
import { HowItWorksArt, KeepsakeArt } from "../_landing/art/heroes";
import { siteFacts } from "../_landing/facts";
import { SiteCards, SitePage, SiteSection, SiteSteps } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "How it works: your pocket, payments and money that waits",
  description: "Where the money goes when someone pays on Tsunagu, what a pocket is, how held money is released, what Tsunagu can and can't do with your money, and what happens if you lose your phone.",
};

/** How it works: every sentence here describes what the product does today (README, ADR-3, 4, 14, 50). */
export default function HowItWorks() {
  const { receiveLimit } = siteFacts();
  const lockDays = MAX_TLC_EXPIRY_LIMIT_MS / 86_400_000;
  return (
    <SitePage current="/how-it-works" kicker="How it works" tate="しくみ" art={<HowItWorksArt />}
      title="Nobody holds your money on the way"
      lede="Tsunagu is one page where people pay you. Each payment moves from their pocket to yours over the Fiber Network, usually in a few seconds, with a small fee. Here is what happens underneath, including what Tsunagu can and can't do.">

      <SiteSection id="pocket" title="Everyone has a pocket" tate="おさいふ"
        intro="A pocket is where your money lives on Tsunagu. It belongs to you, not to Tsunagu.">
        <SiteCards items={[
          { title: "Opened with your face or fingerprint", mark: "鍵", bg: "var(--sakura-light)",
            body: "Your pocket opens with a passkey, the same screen lock you already use. There is no seed phrase to write down and no password to forget." },
          { title: "The keys stay on your device", mark: "守", bg: "var(--matcha-light)",
            body: "The part that signs payments runs inside your browser, so Tsunagu can't spend your money. Its server shows your page and keeps receipts. Its hub passes payments along, and can close a pocket's channel; the money in it then waits on chain for a safety delay until your pocket signs it home." },
          { title: "Take it out any time", mark: "出", bg: "var(--yuzu-light)",
            body: <p>Everything in your pocket can go back to your own CKB wallet whenever you like, from <Link href="/pocket/out">Take money out</Link>.</p> },
        ]} />
      </SiteSection>

      <SiteSection id="paying" title="What happens when someone pays you" tate="しはらい">
        <SiteSteps steps={[
          { title: "They pick something on your page", body: "A treat, an item, a chapter, a place in an order. Tsunagu shows the price in their own money and in CKB, with the fee spelled out before they press anything." },
          { title: "Their pocket pays yours", body: "The payment travels over Fiber, a payment network on the CKB blockchain, from their pocket to yours through Tsunagu's hub. It usually lands in a few seconds." },
          { title: "You both get a receipt", body: "The receipt says what was paid, what it was worth at that moment, and what reached you. Every number on it is read from the network, not typed in by anyone." },
        ]} />
        <p className="site-note"><strong>If you're away when someone pays:</strong> the payment waits at the hub for a while instead of failing. You'll see it under Money as waiting, and it lands if you open your pocket before it expires, an hour for most payments. After that it's released back to the payer. A <Link href="/help#paying">helper</Link> on a computer can take payments while your phone is off.</p>
      </SiteSection>

      <SiteSection id="waits" title="Money that waits" tate="あんしん"
        intro="Group orders, goals, questions, commissions and bookings don't pay you straight away. The money is held until the deal happens.">
        <SiteSteps steps={[
          { title: "The payer's money is held, not sent", body: "It stays locked in the payer's own pocket, tied to this one deal. Neither you nor Tsunagu can spend it while it waits." },
          { title: "The deal happens: you're paid", body: "An order fills, a goal is reached, an answer is delivered. Then the held money becomes yours." },
          { title: "It doesn't: the money stays with the payer", body: `An order that doesn't fill, a goal that isn't reached, a question nobody answers in time: the money is released back to the payer, as soon as the organizer opens Tsunagu, or when the hold's own time runs out at the latest. The payer's pocket takes it in the next time they open Tsunagu. Nobody has to ask for a refund. A deal's deadline is at most ${MAX_HOLD_DAYS} days away, and no hold lasts more than ${lockDays} days.` },
        ]} />
        <p className="site-note">Want to see one? Read about <Link href="/for/group-orders">group orders and goals</Link> or <Link href="/for/replies">questions, commissions and bookings</Link>.</p>
      </SiteSection>

      <SiteSection id="lost" title="If you lose your phone" tate="もしも">
        <div className="site-prose">
          <p>Before your pocket signs anything, it saves a recovery kit, locked with your passkey. If your phone is lost, sign in on a new one with the same passkey and choose &quot;I lost that phone&quot;. Your pocket is closed on the CKB blockchain and everything in it goes back to your own wallet.</p>
          <p>The recovery kit can only bring money home. It can never be used to pay someone.</p>
        </div>
      </SiteSection>

      <SiteSection id="keepsakes" title="Keep a receipt on chain" tate="きねん"
        intro="For an unlock, a club month or a limited edition, a buyer can keep their receipt as a keepsake in their own CKB wallet.">
        <div className="site-split">
          <div className="site-split-art"><KeepsakeArt /></div>
          <div className="site-prose">
            <p>After paying, choose <strong>Keep it on chain</strong>. The receipt becomes a Spore, a digital object on the CKB blockchain, held by your own wallet. It proves the purchase, and you keep it even if Tsunagu goes away.</p>
            <p>Whoever holds it can open what it bought, by signing with the wallet that holds it. Give it to a friend and the access goes with it. For a kept unlock, Tsunagu keeps the file&apos;s key sealed so a new holder can open it; the screen says so before you sign.</p>
            <p>On CKB, anything kept on chain sets aside CKB for its own size, so a keepsake locks about 300 CKB from your wallet. The exact amount shows before you sign, and all of it comes back if you melt the keepsake. It is a separate step from paying, never offered on tips, and always your choice.</p>
          </div>
        </div>
        <p className="site-note" data-testid="keepsake-status"><strong>Coming to the public test network.</strong> Keepsakes are built and work end to end on our local test network: kept, proven, given and melted.</p>
      </SiteSection>

      <SiteSection id="honest" title="What's real today" tate="ほんと">
        <div className="site-prose">
          <p>Tsunagu is built for Fiber&apos;s public test network while Fiber prepares its main network, so the CKB on it is test money. Pockets, payments, group orders and the other flows on this site have run end to end there; Bitcoin Lightning and keepsakes have so far run only on a local test network. The results are written down in the project&apos;s test records.</p>
          {receiveLimit && <p data-testid="receive-limit">{receiveLimit}</p>}
        </div>
      </SiteSection>
    </SitePage>
  );
}
