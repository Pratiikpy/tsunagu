import Link from "next/link";
import type { Theme } from "@tsunagu/core";
import { ICONS as LD } from "../_boards/V3Landing";
import { Svg } from "../_ui/Svg";
import { HowItMoves } from "./art/HowItMoves";
import { ClaimLink } from "./ClaimLink";
import type { SiteFacts } from "./facts";
import { SamplePhone } from "./SamplePage";
import { SiteFooter, SiteHeader, SiteStatus } from "./SiteChrome";
import "./landing.css";

/*
 * The landing page leads with the one thing nobody else does: money that waits until a group order
 * fills (ADR-180). Every sentence is true of the product today and every number is read from this
 * deployment or from core (ADR-86); the protection wording follows audit 09 (ADR-182).
 */

const STEPS = [
  { n: 1, bg: "var(--fuji-light)", art: LD[23], caption: "23 of 30 joined · you're the red circle", seal: ["Held", "保留"] as const, tilt: -8,
    title: "You join, and your share is held", body: "It's set aside in your own pocket, not sent. Nobody can spend it while the order fills: not Hana, not Tsunagu." },
  { n: 2, bg: "var(--yuzu-light)", art: LD[24], caption: "30 of 30 · charged together", seal: ["Paid", "支払済"] as const, tilt: 7,
    title: "It fills: everyone's charged at once", body: "The thread is tied. Hana confirms the order, and every joiner is charged together." },
  { n: 3, bg: "var(--sakura-light)", art: LD[25], caption: "24 of 30 by the deadline · all released", seal: ["Released", "解除"] as const, tilt: -6,
    title: "It doesn't: it's released back", body: "The thread is cut. When the order closes, each joiner's money is released back, and shows in their pocket the next time they open Tsunagu." },
];

function kinds(days: number) {
  return [
    { icon: LD[26], bg: "var(--sakura-light)", title: "Group orders", body: "Charge only if enough people join: fan merch, event tickets, local buying groups and drops." },
    { icon: LD[27], bg: "var(--yuzu-light)", title: "Goals", body: `Pledges are held until the goal is reached, for up to ${days} days.` },
    { icon: LD[28], bg: "var(--matcha-light)", title: "Reply or refund", body: "Questions and commissions are paid only when delivered on time. Bookings, once you mark the session done." },
  ];
}

function facts(days: number) {
  return [
    { icon: LD[29], title: "Nobody holds it on the way", body: "It stays in each joiner's own pocket until the order fills. Tsunagu's hub passes payments along and can't spend them." },
    { icon: LD[30], title: `Never held more than ${days} days`, body: "Every order shows its deadline before anyone joins." },
    { icon: LD[31], title: "Released, not refunded", body: "Nobody has to ask the organizer for their money back. If the order doesn't fill, it's released to each joiner." },
  ];
}

/** Each row is checked against the source linked under the table (ADR-183). */
const COMPARE = [
  { name: "Bank transfer", where: "In the organizer's account from the moment you pay.", miss: "The organizer has to send each person's money back by hand." },
  { name: "PayPal Friends and Family", where: "In the organizer's account from the moment you pay.", miss: "The organizer has to send it back. Personal payments aren't covered by PayPal's Purchase Protection." },
  { name: "Ko-fi goal", where: "Goes straight to the creator, goal reached or not.", miss: "Each payment is the creator's to keep." },
];

const LOOKS: Array<{ look: Theme; name: string; body: string; art: string }> = [
  { look: "sticker", name: "Sticker", body: "Crisp outlines and bright fills. Easy to spot in a busy group chat.", art: "/art/boardv3page-1.svg" },
  { look: "mochi", name: "Mochi", body: "Soft and round, no hard edges. Calm, for a cosy shop.", art: "/art/boardsthememochi-1.svg" },
  { look: "notebook", name: "Notebook", body: "Lined paper, washi tape and blue pen. Feels like a handmade zine.", art: "/art/boardsthemenotebook-1.svg" },
];

function Hero({ f }: { f: SiteFacts }) {
  return (
    <section className="ld-hero" aria-labelledby="ld-title">
      <div className="ld-hero-canvas">
        <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-hero">つなぐ</span>
        <div className="ld-hero-copy">
          <span className="ld-kicker"><Svg svg={LD[7]} />For group buys, pre-orders and goals</span>
          <div className="ld-title-block">
            <h1 id="ld-title" className="display">Nobody&apos;s charged<br /> until the order fills.</h1>
            <p className="ld-sub display"><span className="ld-red-line" aria-hidden="true" />One link. Every way to get paid.</p>
          </div>
          <p className="ld-hero-lede">Run a group order, pre-order or goal from one link. Everyone&apos;s money is held in their own pocket, not yours and not ours, and moves only when the order fills. If it doesn&apos;t, it&apos;s released back. Tips, a shop and memberships live on the same page, for {f.pct}% when you&apos;re paid.</p>
          <ClaimLink id="claim-top" minPocket={f.minPocket} />
          <div className="ld-hero-after">
            <a href="#waits" className="ld-see">See how an order fills <span aria-hidden="true">↓</span></a>
            <SiteStatus status={f.status} />
          </div>
        </div>
        <div className="ld-stage" aria-label="A sample Tsunagu page: a group order for a sticker sheet set at ₱350 each, 23 of 30 joined" role="img">
          <img className="ld-stage-art" src="/art/v3landing-2.svg" alt="" width={1440} height={780} />
          <div className="ld-stage-phone"><SamplePhone look="sticker" size="hero" /></div>
        </div>
      </div>
    </section>
  );
}

function Waits({ f }: { f: SiteFacts }) {
  return (
    <section id="waits" className="ld-section ld-waits" aria-labelledby="waits-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">あんしん</span>
      <div className="ld-wrap">
        <div className="ld-head">
          <span className="ld-badge">The Tsunagu signature</span>
          <h2 id="waits-title" className="display">Money that waits</h2>
          <p>Some payments shouldn&apos;t land until something happens. Joining holds the money in the joiner&apos;s own pocket, sent to no one, and it moves only if the order fills. <Link href="/how-it-works#waits">How money waits</Link>.</p>
        </div>
        <ol className="ld-steps">
          {STEPS.map((s) => (
            <li key={s.n} className="ld-step">
              <div className="ld-step-art" style={{ background: s.bg }}>
                <Svg svg={s.art} />
                <span className="ld-step-caption">{s.caption}</span>
                <span className={`ld-seal${s.seal[0].length > 6 ? " long" : ""}`} style={{ transform: `rotate(${s.tilt}deg)` }} aria-hidden="true"><span className="display">{s.seal[0]}</span><span lang="ja">{s.seal[1]}</span></span>
              </div>
              <div className="ld-step-body">
                <div className="ld-step-title"><span className="ld-step-n display" style={{ background: s.bg }}>{s.n}</span><h3 className="display">{s.title}</h3></div>
                <p>{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="ld-kinds">
          {kinds(f.maxHoldDays).map((k) => (
            <div key={k.title} className="ld-kind">
              <span className="ld-icon-tile big" style={{ background: k.bg }}><Svg svg={k.icon} /></span>
              <div><h3 className="display">{k.title}</h3><p>{k.body}</p></div>
            </div>
          ))}
        </div>
        <ul className="ld-facts">
          {facts(f.maxHoldDays).map((x) => (
            <li key={x.title}><span className="ld-fact-icon"><Svg svg={x.icon} /></span><div><strong>{x.title}</strong><span>{x.body}</span></div></li>
          ))}
        </ul>
        <p className="ld-waits-note"><strong>What the hold promises:</strong> the order fills, or everyone&apos;s money is released. Delivering what was ordered is up to the organizer after that, as with any pre-order, so join organizers you trust. <Link href="/for/group-orders">Group orders in detail</Link>.</p>
      </div>
    </section>
  );
}

function Compare({ f }: { f: SiteFacts }) {
  return (
    <section id="compare" className="ld-section" aria-labelledby="compare-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">くらべる</span>
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id="compare-title" className="display">Why not a bank transfer?</h2>
          <p>Collecting for a group order today usually means everyone pays the organizer first and hopes. Here is where the money sits while the order fills.</p>
        </div>
        <table className="ld-compare">
          <caption className="sr-only">Where a joiner&apos;s money is while a group order fills, and what happens if it doesn&apos;t</caption>
          <thead><tr><th scope="col">Paying with</th><th scope="col">While the order fills</th><th scope="col">If it doesn&apos;t fill</th></tr></thead>
          <tbody>
            {COMPARE.map((c) => (
              <tr key={c.name}><th scope="row">{c.name}</th><td>{c.where}</td><td>{c.miss}</td></tr>
            ))}
            <tr className="ld-compare-us">
              <th scope="row"><span lang="ja" className="ld-pill small">つなぐ</span>Tsunagu</th>
              <td>Held in each joiner&apos;s own pocket. The organizer can&apos;t spend it until the order fills.</td>
              <td>Released back to each joiner when the order closes. {f.pct}% is charged only on orders that fill.</td>
            </tr>
          </tbody>
        </table>
        <p className="ld-sources">Sources: Ko-fi, <a href="https://help.ko-fi.com/hc/en-us/articles/360004392158-Set-your-Ko-fi-Goal">Set your Ko-fi Goal</a>; PayPal, <a href="https://www.paypal.com/us/legalhub/paypal/buyer-protection">Purchase Protection Program</a> (US terms; personal payments are excluded). Checked 11 December 2026.</p>
      </div>
    </section>
  );
}

function Ways({ f }: { f: SiteFacts }) {
  return (
    <section id="ways" className="ld-section ld-ways-section" aria-labelledby="ways-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">いろいろ</span>
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id="ways-title" className="display">Every way to get paid, on the same link</h2>
          <p>Add blocks like stickers. Each takes payment its own way, and they all live on one page. <Link href="/for">See every way to use it</Link>.</p>
        </div>
        <div className="ld-closer">
          <article className="ld-split">
            <div className="ld-split-copy">
              <span className="ld-icon-tile big" style={{ background: "var(--sakura-light)" }}><Svg svg={LD[32]} /></span>
              <h3 className="display">Sell things and files</h3>
              <p>A pay link and QR for every item, stock that counts itself down, meet-up or courier, invoices for clients, and files that open the moment they&apos;re paid.</p>
            </div>
            <div className="ld-split-demo" style={{ background: "var(--sakura-light)" }} aria-hidden="true">
              <div className="ld-demo">
                <span className="ld-demo-kicker">Your pay link is ready</span>
                <span className="ld-demo-link display">tsunagu/hana/shop</span>
                <div className="ld-demo-buttons"><span><Svg svg={LD[33]} />Copy</span><span><Svg svg={LD[34]} />QR</span><span><Svg svg={LD[35]} />Embed</span></div>
                <div className="ld-demo-item"><Svg svg={LD[36]} /><div><strong>Washi tape set</strong><span>Courier · 2 of 10 left</span></div><span className="ld-ok"><Svg svg={LD[37]} />Paid</span></div>
              </div>
            </div>
          </article>
          <article className="ld-split">
            <div className="ld-split-copy">
              <span className="ld-icon-tile big" style={{ background: "var(--matcha-light)" }}><Svg svg={LD[38]} /></span>
              <h3 className="display">Pay as you go</h3>
              <p>Listeners and readers pay by the chapter, and stopping costs at most one chapter. Apps and AI agents pay by the request.</p>
            </div>
            <div className="ld-split-demo" style={{ background: "var(--matcha-light)" }} aria-hidden="true">
              <div className="ld-demo">
                <div className="ld-demo-row"><Svg svg={LD[39]} /><div><strong>Listening · Ink chats</strong><span>2 CKB a chapter · stop any time</span></div></div>
                <div className="ld-demo-bar"><span style={{ width: "46%" }} /></div>
                <div className="ld-demo-kv"><strong>4 chapters so far</strong><span className="display">8 CKB</span></div>
                <span className="ld-demo-btn display">Pause · stop paying</span>
                <span className="ld-demo-note"><Svg svg={LD[40]} />Apps and agents: 0.1 CKB per request</span>
              </div>
            </div>
          </article>
          <article className="ld-split">
            <div className="ld-split-copy">
              <span className="ld-icon-tile big" style={{ background: "var(--yuzu-light)" }}><Svg svg={LD[41]} /></span>
              <h3 className="display">Tips, members and friends</h3>
              <p>Tips with a note, monthly members, income split with collaborators, and settling up a trip with real money, not an IOU.</p>
            </div>
            <div className="ld-split-demo" style={{ background: "var(--yuzu-light)" }} aria-hidden="true">
              <div className="ld-demo">
                <div className="ld-demo-kv"><strong>Trip to Nara</strong><span className="ld-tag">4 friends</span></div>
                <div className="ld-demo-faces"><Svg svg={LD[42]} /><Svg svg={LD[43]} /><Svg svg={LD[44]} /><span>Overall you owe <strong>60 CKB</strong></span></div>
                <span className="ld-demo-btn display">Settle up · Pay 60 CKB</span>
                <hr />
                <div className="ld-demo-kv small"><strong>Split: Hana 80% · Mei 20%</strong><span className="ld-ok"><Svg svg={LD[45]} />Paid</span></div>
              </div>
            </div>
          </article>
          <article className="ld-split">
            <div className="ld-split-copy">
              <span className="ld-icon-tile big" style={{ background: "var(--drop)" }}><Svg svg={LD[46]} /></span>
              <h3 className="display">Priced in your money</h3>
              <p>{f.rusd ? "Set your price once in pesos, yen or any of 12 currencies. Each fan sees it in their own money and pays what it's worth in a stablecoin or CKB at that moment."
                : "Set your price once in pesos, yen or any of 12 currencies. Each fan sees it in their own money and pays what it's worth in CKB at that moment."}</p>
            </div>
            <div className="ld-split-demo" style={{ background: "var(--drop)" }} aria-hidden="true">
              <div className="ld-demo">
                <div className="ld-demo-row"><Svg svg={LD[47]} /><div><strong>Sticker sheet set</strong><span>Price set by Hana in pesos</span></div><span className="display ld-demo-price">₱350</span></div>
                <div className="ld-demo-row small"><Svg svg={LD[48]} />Shown to each fan in their own money</div>
                <div className="ld-codes">{["PHP", "SGD", "JPY", "USD", "EUR", "INR"].map((c) => <span key={c}>{c}</span>)}</div>
                <div className="ld-demo-pays">{f.rusd && <span className="ld-ok"><Svg svg={LD[49]} />Pay in RUSD</span>}<span className="ld-ok fuji"><Svg svg={LD[50]} />Pay in CKB</span></div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

function Moves() {
  return (
    <section id="how" className="ld-section ld-how" aria-labelledby="how-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">ながれ</span>
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id="how-title" className="display">From a tap to a <span className="nowrap">thank-you</span></h2>
          <p>A tip, a sale or a chapter lands in your pocket a few seconds after someone pays. <Link href="/how-it-works">See how it works</Link>.</p>
        </div>
        <HowItMoves />
      </div>
    </section>
  );
}

function Trust({ f }: { f: SiteFacts }) {
  return (
    <section id="trust" className="ld-section ld-trust" aria-labelledby="trust-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">まもる</span>
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id="trust-title" className="display">Who looks after the money</h2>
          <p>You do. Here is exactly what Tsunagu can and can&apos;t do with it.</p>
        </div>
        <ul className="ld-trust-list">
          <li>
            <span className="ld-trust-mark display" lang="ja" aria-hidden="true">鍵</span>
            <h3 className="display">Your pocket, your keys</h3>
            <p>A pocket opens with a passkey: your face, fingerprint or screen lock. The keys that sign payments stay on your device, so Tsunagu can&apos;t spend your money.</p>
          </li>
          <li>
            <span className="ld-trust-mark display" lang="ja" aria-hidden="true">道</span>
            <h3 className="display">What the hub can and can&apos;t do</h3>
            <p>Tsunagu&apos;s hub passes payments between pockets. It can&apos;t spend them. It can close a pocket&apos;s channel, which sends the money in it back on chain after a delay.</p>
          </li>
          <li>
            <span className="ld-trust-mark display" lang="ja" aria-hidden="true">網</span>
            <h3 className="display">Built on open rails</h3>
            <p>Payments run over the <a href="https://www.fiber.world/">Fiber Network</a>, the open-source payment network on the <a href="https://www.nervos.org/">CKB blockchain</a>. Money that waits uses Fiber&apos;s own hold payments.</p>
          </li>
        </ul>
        {f.status && <p className="ld-waits-note"><strong>What&apos;s real today:</strong> {f.status} <Link href="/how-it-works#honest">More</Link>.</p>}
      </div>
    </section>
  );
}

function Questions({ f }: { f: SiteFacts }) {
  const qa = [
    { q: "Do my fans need crypto?", a: <p>Today, yes. A fan pays from a Tsunagu pocket, opened with at least {f.minPocket} CKB from a wallet such as JoyID; it stays theirs to take out. Anyone can open your page and see prices without one, and the page shows them how to get a pocket when they want to pay. Paying from a Bitcoin Lightning wallet, with no pocket, is <Link href="/lightning">coming to the public test network</Link>.</p> },
    { q: "What does it cost?", a: <p>{f.pct}% of each payment you receive, taken out of the price. No monthly fee. Money that waits and is released back costs nothing. The network charges a small fee when a pocket opens or closes. <Link href="/fees">Every fee</Link>.</p> },
    { q: "How do I get my money out?", a: <p>From your pocket, choose Take money out. Everything in it goes back to your own CKB wallet, less a small network fee.</p> },
    { q: "What if I lose my phone?", a: <p>Your pocket saves a recovery kit, locked with your passkey. Sign in on a new phone with the same passkey and the kit brings your money back to your own wallet. <Link href="/how-it-works#lost">How recovery works</Link>.</p> },
  ];
  return (
    <section id="questions" className="ld-section" aria-labelledby="questions-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">しつもん</span>
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id="questions-title" className="display">Questions creators ask first</h2>
          <p>Short answers. <Link href="/help">Help</Link> has the rest.</p>
        </div>
        <div className="site-faq ld-faq">
          {qa.map((x) => (
            <details key={x.q}><summary>{x.q}</summary><div>{x.a}</div></details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Looks() {
  return (
    <section id="looks" className="ld-section ld-looks" aria-labelledby="looks-title">
      <div className="ld-wrap">
        <div className="ld-head">
          <h2 id="looks-title" className="display">Pick a look, change it any time</h2>
          <p>Your blocks, prices and supporters stay put when you switch.</p>
        </div>
        <ul className="ld-look-list">
          {LOOKS.map((l) => (
            <li key={l.look} className="ld-look" data-look={l.look}>
              <img src={l.art} alt="" width={390} height={150} loading="lazy" />
              <div><h3 className="display">{l.name}</h3><p>{l.body}</p></div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Final({ f }: { f: SiteFacts }) {
  return (
    <section className="ld-section ld-final" aria-labelledby="final-title">
      <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-final">むすぶ</span>
      <div className="ld-wrap ld-final-grid">
        <div className="ld-final-copy">
          <h2 id="final-title" className="display">Tie your first knot</h2>
          <p>Claim your link, start a group order, a shop item or a tip jar, and share it today.</p>
          <ClaimLink id="claim-bottom" minPocket={f.minPocket} />
          <SiteStatus status={f.status} />
        </div>
        <div className="ld-final-art" aria-hidden="true"><img src="/art/v3landing-14.svg" alt="" width={1440} height={480} loading="lazy" /></div>
      </div>
    </section>
  );
}

/** The public landing page (design board V3Landing), responsive from phone to desktop. */
export function Landing({ facts: f }: { facts: SiteFacts }) {
  return (
    <div className="ld">
      <a href="#main" className="ld-skip">Skip to the page</a>
      <SiteHeader />
      <main id="main">
        <Hero f={f} />
        <Waits f={f} />
        <Compare f={f} />
        <Ways f={f} />
        <Moves />
        <Trust f={f} />
        <Questions f={f} />
        <Looks />
        <Final f={f} />
      </main>
      <SiteFooter />
    </div>
  );
}
