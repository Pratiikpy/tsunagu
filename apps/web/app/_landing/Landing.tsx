import Link from "next/link";
import { Thread } from "../_ui/Thread";
import { ClaimLink } from "./ClaimLink";

const WAYS = [
  { title: "Shop and checkout", art: "/art/v3landing-11.svg", body: "A pay link and QR code for anything, shop items with stock and delivery, and invoices for clients.", tags: ["Pay link", "QR code", "Shop item", "Invoice"] },
  { title: "Digital goods", art: "/art/v3landing-4.svg", body: "Files, photos and videos that open the moment they are paid, encrypted on your device so nobody else can open them.", tags: ["Unlock", "Files", "Videos"] },
  { title: "Community", art: "/art/v3landing-12.svg", body: "Tips with a note, monthly members who approve each month, splits with collaborators, and settling up with friends for real.", tags: ["Tip jar", "Membership", "Splits", "Settle up"] },
  { title: "Pay as you go", art: "/art/v3landing-10.svg", body: "Pay by the chapter and stop any time; stopping costs at most one chapter. Apps and AI agents can pay per request.", tags: ["Per chapter", "Spend cap", "Per request"] },
];

const STEPS = [
  { n: 1, badge: ["Held", "預かり"], title: "You join, and your money is held", body: "Your 35 CKB is set aside, not sent. Nobody can spend it while the order fills.", joined: 23 },
  { n: 2, badge: ["Paid", "支払済"], title: "Enough people join: it happens", body: "The thread is tied. Everyone is charged together and the creator is paid.", joined: 30 },
  { n: 3, badge: ["Refunded", "返金済"], title: "Not enough: it comes back", body: "The thread is cut and every joiner has their money back, without asking anyone.", joined: 24 },
];

/** The public landing page (design board V3Landing), responsive from phone to desktop. */
export function Landing() {
  return (
    <div className="ld">
      <header className="ld-nav">
        <Link href="/" className="ld-brand" aria-label="Tsunagu home"><span lang="ja" className="home-pill">つなぐ</span><span className="display">Tsunagu</span></Link>
        <nav aria-label="Main" className="ld-links">
          <a href="#ways">Ways to get paid</a>
          <a href="#waits">Money that waits</a>
          <a href="#how">How each works</a>
        </nav>
        <div className="ld-nav-actions">
          <Link href="/signin" className="btn second plain ld-small">Sign in</Link>
          <Link href="/start" className="btn ld-small">Claim your link</Link>
        </div>
      </header>

      <section className="ld-hero" aria-labelledby="ld-title">
        <img src="/art/v3landing-1.svg" alt="" className="ld-hero-art" />
        <div className="ld-hero-copy">
          <span className="ld-kicker">One page for creators, sellers and group organizers</span>
          <h1 id="ld-title" className="display">One link. Every way to get paid. Straight to you.</h1>
          <p>Instant, tiny fees, and nobody in the middle. Sell, unlock, take tips and memberships, charge by the chapter and run group orders from one page anyone can pay.</p>
          <ClaimLink id="claim-top" />
        </div>
        <div className="ld-hero-mock" aria-label="A sample Tsunagu page">
          <div className="ld-mock-card">
            <span className="ld-mock-sample">Sample</span>
            <strong className="display ld-mock-handle">tsunagu/hana</strong>
            <span className="sub">Sticker and stationery group orders from Osaka shops.</span>
            <div className="order-card" style={{ cursor: "default" }}>
              <div className="kv"><span className="pill" style={{ background: "var(--yuzu-light)" }}>Group order <span lang="ja">みんなで</span></span><span className="sub">4 days left</span></div>
              <div className="kv"><strong>Sticker sheet set, batch 3</strong><span className="display">35 CKB</span></div>
              <Thread joined={23} target={30} />
              <div className="kv"><strong>23 of 30 linked</strong><span className="sub">7 more and it happens</span></div>
              <span className="cta">Join for 35 CKB</span>
              <span className="sub" style={{ textAlign: "center" }}>Held, not sent. Not enough people? It comes back by itself.</span>
            </div>
            <div className="block-row"><span className="grow">Send Hana a treat</span><span className="display">from 5 CKB</span></div>
            <div className="block-row"><span className="grow">Unlock: packing day vlog</span><span className="display">3 CKB</span></div>
          </div>
        </div>
      </section>

      <section id="ways" className="ld-section" aria-labelledby="ways-title">
        <span lang="ja" className="ld-tate">いろいろ</span>
        <h2 id="ways-title" className="display">Every way to get paid, on one page</h2>
        <p className="ld-lede">Add blocks like stickers. Each one takes payment its own way, and they all live on one link.</p>
        <div className="ld-ways">
          {WAYS.map((w) => (
            <article key={w.title} className="ld-way">
              <img src={w.art} alt="" />
              <h3 className="display">{w.title}</h3>
              <p>{w.body}</p>
              <ul>{w.tags.map((t) => <li key={t} className="pill">{t}</li>)}</ul>
            </article>
          ))}
        </div>
      </section>

      <section id="waits" className="ld-section ld-waits" aria-labelledby="waits-title">
        <span lang="ja" className="ld-tate">あんしん</span>
        <h2 id="waits-title" className="display">Money that waits</h2>
        <p className="ld-lede">Some payments shouldn&apos;t land until something happens. Tsunagu holds them, not sent to anyone, and gives them back by themselves if it doesn&apos;t happen.</p>
        <ol className="ld-steps">
          {STEPS.map((s) => (
            <li key={s.n} className="ld-step">
              <div className="kv"><span className="ld-step-n display">{s.n}</span><span className={`pill ${s.n === 2 ? "ok" : s.n === 3 ? "no" : "wait"}`}>{s.badge[0]} <span lang="ja">{s.badge[1]}</span></span></div>
              <Thread joined={s.joined} target={30} />
              <h3 className="display">{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="ld-facts">
          <div><strong>Group orders and goals</strong><span>Everyone is charged only if enough people join, or the goal is reached.</span></div>
          <div><strong>Reply or refund</strong><span>A paid question is paid only when it is answered in time.</span></div>
          <div><strong>Nobody holds it in between</strong><span>Not the organizer and not Tsunagu. It stays locked to the deal until it happens or comes back.</span></div>
          <div><strong>Never waits more than 12 days</strong><span>Every deal has a deadline you can see before you pay.</span></div>
        </div>
      </section>

      <section id="how" className="ld-section" aria-labelledby="how-title">
        <span lang="ja" className="ld-tate">しくみ</span>
        <h2 id="how-title" className="display">A closer look at each way</h2>
        <div className="ld-how">
          <article><h3 className="display">Sell anything with a link</h3><p>Make a pay link or a QR code for a table at a market. Stock counts itself down, buyers choose meet-up or courier, and you mark each order sent. Invoices track every client.</p></article>
          <article><h3 className="display">Pay as you go</h3><p>Listeners pay by the chapter within a cap they set, and stopping costs at most one chapter. Apps and AI agents pay by the request from their own Fiber node.</p></article>
          <article><h3 className="display">Tips, members and friends</h3><p>Take tips with a note and monthly memberships, split income with collaborators, and settle up a trip with real money, not an IOU.</p></article>
          <article><h3 className="display">Your money, your pocket</h3><p>Payments land in a pocket only your passkey unlocks. Tsunagu never holds your money, and you can take it out to your own wallet any time.</p></article>
        </div>
      </section>

      <section className="ld-section ld-final" aria-labelledby="final-title">
        <span lang="ja" className="ld-tate">むすぶ</span>
        <h2 id="final-title" className="display">Tie your first knot</h2>
        <p className="ld-lede">Claim your link, add a shop item, a tip jar or a group order, and share it today.</p>
        <ClaimLink id="claim-bottom" />
      </section>

      <footer className="ld-foot">
        <span lang="ja" className="home-pill">つなぐ</span>
        <span>One link. Every way to get paid. Payments run on the Fiber Network, on CKB.</span>
        <nav aria-label="Footer"><a href="#ways">Ways to get paid</a><a href="#waits">Money that waits</a><Link href="/signin">Sign in</Link></nav>
      </footer>
    </div>
  );
}
