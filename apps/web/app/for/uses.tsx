import Link from "next/link";
import type { ReactNode } from "react";
import { MAX_HOLD_DAYS } from "@tsunagu/core";

/**
 * The ways to use Tsunagu, one page each. Every claim is something the product does today; the
 * numbers come from the code (MAX_HOLD_DAYS) or from decisions recorded in docs/DECISIONS.md.
 */
export interface Use {
  slug: string; tate: string; bg: string; mark: string;
  name: string; who: string; title: string; lede: string;
  blocks: ReadonlyArray<{ title: string; body: ReactNode; /** Its own kanji on the card. */ mark?: string }>;
  steps: ReadonlyArray<{ title: string; body: ReactNode }>;
  good: ReadonlyArray<string>;
  /** A plain limit of what the block promises, shown under "Why it works". */
  note?: ReactNode;
}

export const USES: ReadonlyArray<Use> = [
  {
    slug: "selling", tate: "うる", bg: "var(--sakura-light)", mark: "売", name: "Selling",
    who: "Makers, artists and small shops",
    title: "Sell things, files and stories from one link",
    lede: "Physical items with stock, digital files that open the moment they're paid, stories sold a chapter at a time, and invoices for clients.",
    blocks: [
      { title: "Shop items", mark: "店", body: "Set a price and stock. Buyers choose meet-up or courier, the stock counts itself down, and a unit someone walks away from is released after two minutes." },
      { title: "Unlocks", mark: "開", body: "Files, photos, audio and video, encrypted in your browser before they're uploaded. They open for the buyer the moment the payment lands." },
      { title: "Chapters", mark: "章", body: "Audio or video sold one chapter at a time. Listeners set a spend cap and can stop whenever they like; stopping costs at most one chapter. The first chapter can be free for anyone, even without a pocket." },
      { title: "Invoices", mark: "請", body: "Send a client a bill with its own link. It shows paid, overdue or cancelled, and can be paid only once." },
    ],
    steps: [
      { title: "Add the block", body: "Pick Shop, Unlock, Chapters or Invoice and fill in the price." },
      { title: "Share the link or QR code", body: "Each item has its own pay link and QR code, and can be embedded on your own site." },
      { title: "Get paid as it sells", body: "Money lands in your pocket in seconds, and the receipt names exactly what was bought." },
    ],
    good: ["Price in your own currency; buyers see theirs", "Receipts name the item, file or chapter", "Ten buyers racing for the last unit: exactly one gets it"],
  },
  {
    slug: "group-orders", tate: "みんなで", bg: "var(--yuzu-light)", mark: "集", name: "Group orders and goals",
    who: "Organizers of group buys, events and drops",
    title: "Charge only if enough people join",
    lede: "Everyone's money is held in their own pocket while the order fills. If it fills, everyone is charged together. If it doesn't, each joiner's money goes back when the order closes.",
    blocks: [
      { title: "Group orders", mark: "集", body: "Set how many people you need, a price each and a deadline. Nobody can join past the number you set, and two people racing for the last place can't both get it." },
      { title: "Goals", mark: "標", body: `Raise towards an amount. Supporters can give more than the minimum and the goal keeps taking support until you confirm it. Nothing waits more than ${MAX_HOLD_DAYS} days.` },
    ],
    steps: [
      { title: "Publish the order", body: "Name it, set the price, the number of people and the deadline." },
      { title: "People join and their money is held", body: "Their faces link up on the order as they join. The money stays in their own pockets, locked to this order." },
      { title: "Confirm when it fills", body: "Press Confirm and everyone is charged at once. Miss the deadline and everyone's money goes back." },
    ],
    good: ["No refunds to chase: money from an order that doesn't fill goes back without anyone asking", "The deadline is shown before anyone pays", "Nobody can spend a joiner's money while the order fills, not the organizer and not Tsunagu", "Changed your mind before it fills? Close it early and every joiner's money is released back"],
    note: <><strong>What the hold promises:</strong> the order fills, or everyone&apos;s money is released. It doesn&apos;t cover delivery: once an order fills, the organizer is paid and sending what was ordered is up to them, as with any pre-order. Joiners should know who they&apos;re buying from.</>,
  },
  {
    slug: "replies", tate: "こたえる", bg: "var(--matcha-light)", mark: "答", name: "Questions, commissions and bookings",
    who: "Experts, artists and coaches",
    title: "Get paid when you deliver, on time",
    lede: "Someone pays to ask a question, order a commission or book a session. Their money is held until you deliver, and goes back if you don't.",
    blocks: [
      { title: "Questions", mark: "問", body: "A fan asks and holds the price. You answer before the deadline and you're paid; they read the answer once the payment has gone through." },
      { title: "Commissions", mark: "描", body: "Deliver a file. The buyer can open it once it's paid." },
      { title: "Bookings", mark: "約", body: "Offer times. Once the session is over, mark it done and you're paid. Can't make it? Decline, and the hold is cancelled at once, so the money goes back." },
    ],
    steps: [
      { title: "Add the block", body: "Choose Questions, Commission or Booking, set the price and how long you take." },
      { title: "Requests arrive with the money held", body: "You see exactly what's waiting for you and when each one is due." },
      { title: "Deliver and get paid", body: "If the connection drops halfway, finishing the payment still works later." },
    ],
    good: ["Fans don't risk paying for silence", "You see every deadline on Home", "Declining is one tap, and nobody has to ask for a refund"],
  },
  {
    slug: "tips-and-members", tate: "おうえん", bg: "var(--fuji-light)", mark: "応", name: "Tips, members and splits",
    who: "Streamers, writers and anyone with supporters",
    title: "Let people support you, and share it fairly",
    lede: "Tips with a note, monthly members, a thank-you wall, and income shared automatically with the people you make things with.",
    blocks: [
      { title: "Tip jar", mark: "礼", body: "Fans pick an amount or type their own and can leave a note. Notes can appear on your thank-you wall." },
      { title: "Memberships", mark: "会", body: "A monthly price for members. A member who stops renewing keeps the month they paid for and isn't charged again for it." },
      { title: "Splits", mark: "分", body: "Give a collaborator a share of any block, even access for apps. Their share is sent to them when the sale lands." },
      { title: "Stream overlay", mark: "映", body: "Show new treats on your stream with a browser source." },
    ],
    steps: [
      { title: "Add a tip jar or membership", body: "Pick amounts in CKB or in your own currency." },
      { title: "Share your page", body: "One link holds everything: tips, members and the wall." },
      { title: "Watch it come in", body: "Home, Money and Stats show the same totals, after splits." },
    ],
    good: ["Supporters see their own name on the wall", "Splits are exact to the smallest unit", "Totals you can trust: every screen agrees"],
  },
  {
    slug: "settle-up", tate: "わりかん", bg: "var(--drop)", mark: "割", name: "Settle up with friends",
    who: "Friends on a trip, flatmates and teams",
    title: "Split costs and settle up with real money",
    lede: "Add what each person paid, see who owes whom, and settle it in a tap. Not an IOU: the money actually moves.",
    blocks: [
      { title: "Shared tab", mark: "割", body: "Invite friends with a link. Anyone in the tab can add an expense, and whoever added one can fix it until someone pays." },
      { title: "Few payments", mark: "少", body: "The tab works out who pays whom, so everyone ends up even with as few payments as it can." },
      { title: "Pay in parts", mark: "部", body: "A big debt can be paid in parts. The tab shows what can go through right now and keeps the rest owed." },
    ],
    steps: [
      { title: "Start a tab and invite people", body: "They join from the link, signed in or not." },
      { title: "Add expenses as you go", body: "Hotel, dinner, tickets: who paid and who shares it." },
      { title: "Settle up", body: "Each person pays what they owe from their pocket, and the tab marks it paid." },
    ],
    good: ["Nobody has to chase anyone", "Partial payments are counted exactly", "Everyone sees the same tab"],
  },
  {
    slug: "apps", tate: "きかい", bg: "var(--sakura-light)", mark: "機", name: "Apps and AI agents",
    who: "Developers and API makers",
    title: "Get paid per request by apps and agents",
    lede: "Open your shop or your answers to apps over HTTP 402. Each call is paid before it is answered: no accounts, no API keys, no subscriptions.",
    blocks: [
      { title: "Pay per request", mark: "払", body: "Set a price per call. An app gets a quote, pays it from its own Fiber node, and asks again with the proof." },
      { title: "Your listings, priced", mark: "品", body: "Apps read your shop, unlocks and other public listings, the same ones fans see on your page." },
      { title: "Nothing to manage", mark: "楽", body: "No keys to issue or revoke. Each payment buys exactly one answer." },
    ],
    steps: [
      { title: "Switch on app access", body: "Add the App access block and set a price per request." },
      { title: "Share your endpoint", body: "Apps call mytsunagu.online/api/x/yourname. The developer page shows the whole exchange." },
      { title: "Get paid per call", body: "Each paid request lands in your pocket like any other sale." },
    ],
    good: ["Machines can pay you without a sign-up", "Every call is paid before it is answered", "Works with any Fiber node"],
  },
];

export function useBySlug(slug: string): Use | undefined {
  return USES.find((u) => u.slug === slug);
}

export function UseLinks({ except }: { except?: string }) {
  return (
    <ul className="site-cards">
      {USES.filter((u) => u.slug !== except).map((u) => (
        <li key={u.slug} className="site-card">
          <span className="site-card-mark display" style={{ background: u.bg }} aria-hidden="true">{u.mark}</span>
          <h3 className="display">{u.name}</h3>
          <div className="site-card-body"><p>{u.who}. {u.lede}</p><Link className="site-more" href={`/for/${u.slug}`}>Read about {u.name.toLowerCase()}</Link></div>
        </li>
      ))}
    </ul>
  );
}
