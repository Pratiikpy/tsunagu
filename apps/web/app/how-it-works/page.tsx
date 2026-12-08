import type { Metadata } from "next";
import Link from "next/link";
import { MAX_HOLD_DAYS } from "@tsunagu/core";
import { SiteCards, SitePage, SiteSection, SiteSteps } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "How Tsunagu works: your pocket, payments and money that waits",
  description: "Where the money goes when someone pays on Tsunagu, what a pocket is, how held money comes back, and what happens if you lose your phone.",
};

/** How it works: every sentence here describes what the product does today (README, ADR-3, 4, 14, 50). */
export default function HowItWorks() {
  return (
    <SitePage current="/how-it-works" kicker="How it works" tate="しくみ"
      title="Your money goes straight to you, and nobody holds it in between"
      lede="Tsunagu is one page where people pay you. The payment moves from their pocket to yours over the Fiber Network, in seconds, with a tiny fee. Here is what happens underneath.">

      <SiteSection id="pocket" title="Everyone has a pocket" tate="おさいふ"
        intro="A pocket is where your money lives on Tsunagu. It belongs to you, not to Tsunagu.">
        <SiteCards items={[
          { title: "Opened with your face or fingerprint", mark: "鍵", bg: "var(--sakura-light)",
            body: "Your pocket opens with a passkey, the same screen lock you already use. There is no seed phrase to write down and no password to forget." },
          { title: "The keys stay on your device", mark: "守", bg: "var(--matcha-light)",
            body: "The part that signs payments runs inside your browser. Tsunagu's server shows your page and keeps receipts, but it cannot move anyone's money." },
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
        <p className="site-note"><strong>If you're away when someone pays:</strong> the payment waits at the hub for you instead of failing. You'll see it under Money as waiting, and it lands the next time you open your pocket.</p>
      </SiteSection>

      <SiteSection id="waits" title="Money that waits" tate="あんしん"
        intro="Group orders, goals, questions, commissions and bookings don't pay you straight away. The money is held until the deal happens.">
        <SiteSteps steps={[
          { title: "The payer's money is held, not sent", body: "It stays locked in the payer's own pocket, tied to this one deal. Neither you nor Tsunagu can spend it while it waits." },
          { title: "The deal happens: you're paid", body: "An order fills, a goal is reached, an answer is delivered. Then the held money becomes yours." },
          { title: "It doesn't: the money stays with the payer", body: `An order that doesn't fill, a goal that isn't reached, a question nobody answers in time: the money never left the payer's own pocket, and it is free again there. Nobody has to ask for a refund. If the payer is away, their pocket finishes freeing it the next time they open it. Nothing waits more than ${MAX_HOLD_DAYS} days.` },
        ]} />
        <p className="site-note">Want to see one? Read about <Link href="/for/group-orders">group orders and goals</Link> or <Link href="/for/replies">questions, commissions and bookings</Link>.</p>
      </SiteSection>

      <SiteSection id="lost" title="If you lose your phone" tate="もしも">
        <div className="site-prose">
          <p>Before your pocket signs anything, it saves a recovery kit, locked with your passkey. If your phone is lost, sign in on a new one with the same passkey and choose &quot;I lost that phone&quot;. Your pocket is closed on the CKB blockchain and everything in it goes back to your own wallet.</p>
          <p>The recovery kit can only bring money home. It can never be used to pay someone.</p>
        </div>
      </SiteSection>

      <SiteSection id="honest" title="What's real today" tate="ほんと">
        <div className="site-prose">
          <p>Tsunagu runs on Fiber&apos;s public test network while Fiber prepares its main network, so the CKB on it is test money. Every flow on this site has been run end to end there or on a local network, and the results are written down in the project&apos;s test records.</p>
        </div>
      </SiteSection>
    </SitePage>
  );
}
