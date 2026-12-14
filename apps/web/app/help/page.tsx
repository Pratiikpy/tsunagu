import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LOCAL_CURRENCIES, MAX_HOLD_DAYS, MAX_TLC_EXPIRY_LIMIT_MS, MIN_POCKET_FUNDING_SHANNONS } from "@tsunagu/core";
import { pocketSettings } from "@/lib/server";
import { HelpArt } from "../_landing/art/heroes";
import { siteFacts } from "../_landing/facts";
import { SitePage, SiteSection } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "Help: common questions",
  description: "Answers to the questions people ask most about Tsunagu: pockets, paying, money that waits, fees, lost phones and taking money out.",
};

type QA = { q: string; a: ReactNode };

/** Help: short answers, each true of the product today (numbers from core and this deployment). */
export default function Help() {
  const pct = pocketSettings.platformFeeBasisPoints / 100;
  const minPocket = (MIN_POCKET_FUNDING_SHANNONS / 100_000_000n).toString();
  const currencies = Object.keys(LOCAL_CURRENCIES).length;
  const { receiveLimit } = siteFacts();
  const lockDays = MAX_TLC_EXPIRY_LIMIT_MS / 86_400_000;
  const groups: Array<{ id: string; title: string; items: QA[] }> = [
    { id: "start", title: "Getting started", items: [
      { q: "What is Tsunagu?", a: <p>One link where people pay you every way you need: tips, a shop, unlocks, chapters, memberships, group orders, paid questions, invoices, settling up with friends, and paid access for apps. <Link href="/for">See the ways to use it</Link>.</p> },
      { q: "What do I need to start?", a: <p>A phone or computer with a passkey (your face, fingerprint or screen lock). Claim your link, then open your pocket with at least {minPocket} CKB from a CKB wallet such as JoyID.</p> },
      { q: "Do the people paying me need crypto?", a: <p>Today, yes: a Tsunagu pocket with CKB in it. They open one with at least {minPocket} CKB from a CKB wallet such as JoyID, and it stays theirs to take out. Anyone can look at your page and see prices without one; the page shows them how to get one when they want to pay. Paying from a Bitcoin Lightning wallet instead, with no pocket, is coming to the public test network. <Link href="/lightning">Pay with Lightning</Link>.</p> },
    ]},
    { id: "paying", title: "Getting paid", items: [
      { q: "How fast does money arrive?", a: <p>Usually within a few seconds. It moves over the Fiber Network straight from their pocket to yours.</p> },
      { q: "What if I'm offline when someone pays?", a: <p>The payment waits at the hub for a while instead of failing. It shows under Money as waiting, and lands if you open your pocket before it expires, an hour for most payments; after that it&apos;s released back to the payer. A helper on a computer can take payments for you while your phone is off.</p> },
      { q: "Which currencies can I price in?", a: <p>CKB{pocketSettings.rusd ? ", RUSD (a dollar stablecoin)" : ""}, or any of {currencies} everyday currencies. A price in your own money is converted at the moment someone pays, and they see it in theirs.</p> },
      ...(receiveLimit ? [{ q: "Is there a limit on what I can receive?", a: <p data-testid="receive-limit">{receiveLimit}</p> }] : []),
      { q: "What does it cost?", a: <p>{pct}% of each payment, and nothing per month. <Link href="/fees">See every fee</Link>.</p> },
    ]},
    { id: "waits", title: "Money that waits", items: [
      { q: "What does held mean?", a: <p>For group orders, goals, questions, commissions and bookings, the payer&apos;s money is locked in their own pocket for that deal. It becomes yours when the deal happens and is released back to them if it doesn&apos;t. <Link href="/how-it-works#waits">How money waits</Link>.</p> },
      { q: "How long can money wait?", a: <p>A deal&apos;s deadline is at most {MAX_HOLD_DAYS} days away, and every deal shows it before anyone pays. If the deal doesn&apos;t happen, the money is released back as soon as the organizer opens Tsunagu, or when the hold&apos;s own time runs out at the latest, which is never more than {lockDays} days after the payer joined. The payer&apos;s pocket shows that date.</p> },
      { q: "Do I have to give refunds?", a: <p>Not for held money: if a deal doesn&apos;t happen, the money is released back to each payer, and their pocket finishes it the next time they open Tsunagu. Nobody has to ask for it. Ordinary payments, like tips, shop sales, unlocks, club months and bills, land at once. If you can&apos;t or won&apos;t honour one, open its receipt or order and tap Refund this payment: the buyer gets back everything they paid, and your pocket also pays the {pct}% routing fee on the way back. A sale paid with Bitcoin Lightning from outside Tsunagu can&apos;t be sent back from here; settle it with the buyer directly.</p> },
    ]},
    { id: "bitcoin", title: "Bitcoin and keepsakes", items: [
      { q: "Can fans pay with Bitcoin?", a: <p>Soon. From any Lightning wallet, with no CKB and no sign-up: tips, shop items, unlocks and bills. It works end to end on our local test network, and comes to the public test network once Fiber&apos;s Bitcoin bridge is set up there. <Link href="/lightning">Pay with Lightning</Link>.</p> },
      { q: "Why can't Lightning pay for a group order or a goal?", a: <p>Those hold money until something happens, for up to {MAX_HOLD_DAYS} days. A Lightning payment can only be held for about a day, so money that waits is paid from a pocket.</p> },
      { q: "What does a Lightning payment cost?", a: <p>The {pct}% Tsunagu fee doesn&apos;t apply. The fan pays the bridge&apos;s fee for the swap, shown at checkout before they pay. Lightning is offered only where that fee is at most a fifth of what the fan pays; a smaller payment is made from a pocket instead. You receive the full price. <Link href="/fees#lightning">See fees</Link>.</p> },
      { q: "What is a keepsake?", a: <p>A receipt kept on the CKB blockchain, in your own wallet, for an unlock, a club month or a limited edition. Whoever holds it can open what it bought, and it can be given away. It is coming to the public test network. <Link href="/how-it-works#keepsakes">More about keepsakes</Link>.</p> },
      { q: "Does a keepsake cost anything?", a: <p>It sets aside about 300 CKB from your wallet while you keep it, and all of it comes back if you melt it. The exact amount shows before you sign.</p> },
    ]},
    { id: "safety", title: "Your money and your phone", items: [
      { q: "Can Tsunagu take my money?", a: <p>No. Tsunagu can&apos;t spend your money: the keys that sign payments stay on your device. It can pause your pocket, though: its hub can close a pocket&apos;s channel on chain without you, and then your money waits a safety period (about 4 hours on the test network) until your pocket, the next time you open Tsunagu, signs it back to your wallet, with the transaction shown. Three more things to know: the hub sees each payment&apos;s secret once that payment completes; while your pocket is closed for days, it relies on the hub being honest; and Tsunagu&apos;s server carries your pocket&apos;s messages to the hub. Non-custodial, not trustless.</p> },
      { q: "What if I lose my phone?", a: <p>Sign in on a new phone with the same passkey and choose &quot;I lost that phone&quot;. Your pocket is closed on the CKB blockchain and its money goes back to your own wallet.</p> },
      { q: "How do I take money out?", a: <p>From your pocket, choose Take money out. It goes back to your own CKB wallet.</p> },
    ]},
    { id: "apps", title: "Apps and developers", items: [
      { q: "Can apps and AI agents pay me?", a: <p>Yes. Switch on access for apps, set a price per request, and apps pay each call from their own Fiber node. <Link href="/developers">Read the developer guide</Link>.</p> },
    ]},
  ];
  return (
    <SitePage current="/help" kicker="Help" tate="てつだい" art={<HelpArt />} title="Questions people ask"
      lede="Short answers to the questions that come up most. Each one links to the page that explains more.">
      {groups.map((g) => (
        <SiteSection key={g.id} id={g.id} title={g.title}>
          <div className="site-faq">
            {g.items.map((x) => (
              <details key={x.q}>
                <summary>{x.q}</summary>
                <div>{x.a}</div>
              </details>
            ))}
          </div>
        </SiteSection>
      ))}
    </SitePage>
  );
}
