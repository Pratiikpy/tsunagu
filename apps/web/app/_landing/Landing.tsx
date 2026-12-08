import Link from "next/link";
import { MAX_HOLD_DAYS, type Theme } from "@tsunagu/core";
import { ICONS as LD } from "../_boards/V3Landing";
import { Svg } from "../_ui/Svg";
import { ClaimLink } from "./ClaimLink";
import { SamplePhone } from "./SamplePage";
import "./landing.css";

/** Ways to get paid (board V3Landing): every claim here is something the product does today. */
function ways(rusd: boolean) {
  return [
    { title: "Shop and checkout", bg: "var(--sakura-light)", icon: LD[15], art: <img src="/art/v3landing-5.svg" alt="" width={226} height={150} />,
      body: "A pay link and QR code for every item, shop items with stock and delivery, and invoices for clients.", tags: ["Pay link", "QR code", "Shop item", "Invoice"] },
    { title: "Digital goods", bg: "var(--fuji-light)", icon: LD[17], art: <Svg svg={LD[16]} />,
      body: "Files, photos, audio and videos that open the moment they are paid, encrypted on your device. No waiting for someone to send them.", tags: ["Unlock", "Files", "Photos", "Videos"] },
    { title: "Community", bg: "var(--yuzu-light)", icon: LD[18], art: <img src="/art/v3landing-6.svg" alt="" width={226} height={150} />,
      body: "Tips with a note, monthly members, a thank-you wall, splits with collaborators, and settling up with friends for real.", tags: ["Tip jar", "Membership", "Splits", "Settle up"] },
    { title: "Pay as you go", bg: "var(--matcha-light)", icon: LD[20], art: <Svg svg={LD[19]} />,
      body: "Pay by the chapter and stop any time; stopping costs at most one chapter. Apps and AI agents can pay per request.", tags: ["Per chapter", "Spend cap", "Per request"] },
    { title: "Pay from anywhere", bg: "var(--drop)", icon: LD[22], art: <Svg svg={LD[21]} />,
      body: rusd ? "Prices show in your own money. Fans in any country pay in a stablecoin or CKB, with no card and no bank in between."
        : "Prices show in your own money. Fans in any country pay in CKB, with no card and no bank in between.",
      tags: rusd ? ["Local prices", "Stablecoin", "CKB"] : ["Local prices", "12 currencies", "CKB"] },
  ];
}

const STEPS = [
  { n: 1, bg: "var(--fuji-light)", art: LD[23], caption: "23 of 30 linked · you're the red circle", seal: ["Held", "預かり"] as const, tilt: -8,
    title: "You join, and your money is held", body: "Your 35 CKB is set aside, not sent. Nobody can spend it while the order fills." },
  { n: 2, bg: "var(--yuzu-light)", art: LD[24], caption: "30 of 30 · everyone charged together", seal: ["Paid", "支払済"] as const, tilt: 7,
    title: "Enough people join: it happens", body: "The thread is tied. Everyone is charged together and Hana is paid." },
  { n: 3, bg: "var(--sakura-light)", art: LD[25], caption: "24 of 30 by the deadline · all refunded", seal: ["Refunded", "返金済"] as const, tilt: -6,
    title: "Not enough: it comes back", body: "The thread is cut and every joiner has their money back, without asking anyone." },
];

const KINDS = [
  { icon: LD[26], bg: "var(--sakura-light)", title: "Group orders", body: "Charge only if enough people join. Fan merch, events, local buying groups and drops." },
  { icon: LD[27], bg: "var(--yuzu-light)", title: "Goals and crowdfunding", body: `Pledges wait until the goal is reached, for up to ${MAX_HOLD_DAYS} days.` },
  { icon: LD[28], bg: "var(--matcha-light)", title: "Reply or refund", body: "Questions, commissions and bookings are paid only when delivered on time." },
];

const FACTS = [
  { icon: LD[29], title: "Nobody holds it in between", body: "Not the organizer and not Tsunagu. It stays locked to the deal until it happens or comes back." },
  { icon: LD[30], title: `Never waits more than ${MAX_HOLD_DAYS} days`, body: "Every deal has a deadline you can see before you pay." },
  { icon: LD[31], title: "Nothing to claim", body: "If it doesn't happen, the money comes back to each pocket. Nobody has to ask for it." },
];

const LOOKS: Array<{ look: Theme; name: string; body: string; tilt: number }> = [
  { look: "sticker", name: "Sticker", body: "Crisp outlines and bright fills. Easy to spot in a busy group chat.", tilt: -2 },
  { look: "mochi", name: "Mochi", body: "Soft and round, no hard edges. Calm, for a cosy shop.", tilt: 1.5 },
  { look: "notebook", name: "Notebook", body: "Lined paper, washi tape and blue pen. Feels like a handmade zine.", tilt: -1.5 },
];

/** The public landing page (design board V3Landing), responsive from phone to desktop. */
export function Landing({ rusd }: { rusd: boolean }) {
  return (
    <div className="ld">
      <a href="#main" className="ld-skip">Skip to the page</a>
      <header className="ld-nav">
        <Link href="/" className="ld-brand"><span lang="ja" className="ld-pill">つなぐ</span><span className="display ld-word">Tsunagu</span></Link>
        <nav aria-label="Main" className="ld-links">
          <a href="#ways">Ways to get paid</a>
          <a href="#waits">Money that waits</a>
          <a href="#closer">How each works</a>
          <a href="#looks">Looks</a>
        </nav>
        <div className="ld-nav-actions">
          <Link href="/signin" className="ld-signin press">Sign in</Link>
          <Link href="/start" className="ld-cta-small press">Claim your link</Link>
        </div>
      </header>

      <main id="main">
        <section className="ld-hero" aria-labelledby="ld-title">
          <div className="ld-hero-canvas">
            <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-hero">つなぐ</span>
            <div className="ld-hero-copy">
              <span className="ld-kicker"><Svg svg={LD[7]} />One page for creators, sellers and group organizers</span>
              <div className="ld-title-block">
                <h1 id="ld-title" className="display">One link.<br /> Every way to get paid.<span className="sr-only"> Straight to you.</span></h1>
                <p className="ld-sub display" aria-hidden="true"><span className="ld-red-line" />Straight to you.</p>
              </div>
              <p className="ld-hero-lede">Instant, tiny fees, and nobody in the middle. Sell, unlock, take tips and memberships, charge by the chapter and run group orders from one page anyone can pay, from anywhere.</p>
              <ul className="ld-chips" aria-label="What a page can do">
                <li style={{ background: "var(--sakura-light)" }}><span><Svg svg={LD[8]} /></span>Shop and checkout</li>
                <li style={{ background: "var(--fuji-light)" }}><span><Svg svg={LD[9]} /></span>Digital goods</li>
                <li style={{ background: "var(--yuzu-light)" }}><span><Svg svg={LD[10]} /></span>Community</li>
                <li style={{ background: "var(--matcha-light)" }}><span><Svg svg={LD[11]} /></span>Pay as you go</li>
                <li style={{ background: "var(--drop)" }}><span><Svg svg={LD[12]} /></span>Pay from anywhere</li>
              </ul>
              <ClaimLink id="claim-top" />
            </div>
            <div className="ld-stage" aria-label="A sample Tsunagu page" role="img">
              <img className="ld-stage-art" src="/art/v3landing-2.svg" alt="" width={1440} height={780} />
              <div className="ld-stage-phone"><SamplePhone look="sticker" size="hero" /></div>
            </div>
          </div>
        </section>

        <section id="ways" className="ld-section ld-ways-section" aria-labelledby="ways-title">
          <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">いろいろ</span>
          <div className="ld-wrap">
            <div className="ld-head">
              <h2 id="ways-title" className="display">Every way to get paid, on one page</h2>
              <p>Add blocks like stickers. Each one takes payment its own way, and they all live on one link.</p>
            </div>
            <div className="ld-ways">
              {ways(rusd).map((w) => (
                <article key={w.title} className="ld-way">
                  <div className="ld-way-art" style={{ background: w.bg }}>{w.art}</div>
                  <div className="ld-way-body">
                    <span className="ld-icon-tile" style={{ background: w.bg }}><Svg svg={w.icon} /></span>
                    <h3 className="display">{w.title}</h3>
                    <p>{w.body}</p>
                    <ul>{w.tags.map((t) => <li key={t}>{t}</li>)}</ul>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="waits" className="ld-section ld-waits" aria-labelledby="waits-title">
          <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">あんしん</span>
          <div className="ld-wrap">
            <div className="ld-head">
              <span className="ld-badge">The Tsunagu signature</span>
              <h2 id="waits-title" className="display">Money that waits</h2>
              <p>Some payments shouldn&apos;t land until something happens. Tsunagu holds them, not sent to anyone, and gives them back by themselves if it doesn&apos;t happen.</p>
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
              {KINDS.map((k) => (
                <div key={k.title} className="ld-kind">
                  <span className="ld-icon-tile big" style={{ background: k.bg }}><Svg svg={k.icon} /></span>
                  <div><h3 className="display">{k.title}</h3><p>{k.body}</p></div>
                </div>
              ))}
            </div>
            <ul className="ld-facts">
              {FACTS.map((f) => (
                <li key={f.title}><span className="ld-fact-icon"><Svg svg={f.icon} /></span><div><strong>{f.title}</strong><span>{f.body}</span></div></li>
              ))}
            </ul>
          </div>
        </section>

        <section id="closer" className="ld-section" aria-labelledby="closer-title">
          <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-right">しくみ</span>
          <div className="ld-wrap">
            <div className="ld-head">
              <h2 id="closer-title" className="display">A closer look at each way</h2>
              <p>The same page, the same pocket, the same receipts. Here is what each kind of block looks like when someone pays.</p>
            </div>
            <div className="ld-closer">
              <article className="ld-split">
                <div className="ld-split-copy">
                  <span className="ld-icon-tile big" style={{ background: "var(--sakura-light)" }}><Svg svg={LD[32]} /></span>
                  <h3 className="display">Sell anything with a link</h3>
                  <p>Make a pay link or a QR for a table at a market. Stock counts itself down, buyers pick meet-up or courier, and invoices track every client.</p>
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
                  <p>Listeners and readers pay by the chapter, and stopping costs at most one chapter. Apps and AI agents pay by the request. You never pay ahead.</p>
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
                  <p>Take tips with a note and monthly memberships, split income with collaborators, and settle up a trip with real money, not an IOU.</p>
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
                  <h3 className="display">Paid from anywhere</h3>
                  <p>{rusd ? "Set your price once. Fans see it in their own money and pay in a stablecoin or CKB, from any country, without a card."
                    : "Set your price once in your own money. Fans see it in theirs and pay in CKB, from any country, without a card."}</p>
                </div>
                <div className="ld-split-demo" style={{ background: "var(--drop)" }} aria-hidden="true">
                  <div className="ld-demo">
                    <div className="ld-demo-row"><Svg svg={LD[47]} /><div><strong>Sticker sheet set</strong><span>Price set by Hana in pesos</span></div><span className="display ld-demo-price">₱350</span></div>
                    <div className="ld-demo-row small"><Svg svg={LD[48]} />Shown to each fan in their own money</div>
                    <div className="ld-codes">{["PHP", "SGD", "JPY", "USD", "EUR", "INR"].map((c) => <span key={c}>{c}</span>)}</div>
                    <div className="ld-demo-pays">{rusd && <span className="ld-ok"><Svg svg={LD[49]} />Pay in RUSD</span>}<span className="ld-ok fuji"><Svg svg={LD[50]} />Pay in CKB</span></div>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section id="looks" className="ld-section ld-looks" aria-labelledby="looks-title">
          <div className="ld-wrap">
            <div className="ld-head">
              <h2 id="looks-title" className="display">Pick a look, change it any time</h2>
              <p>Three looks to start. Your blocks, prices and supporters stay put when you switch.</p>
            </div>
            {/* On a phone the looks scroll sideways, so the list takes focus for the arrow keys. */}
            <ul className="ld-look-list" tabIndex={0} aria-label="The three looks">
              {LOOKS.map((l) => (
                <li key={l.look} className="ld-look">
                  <div className="ld-look-phone" style={{ transform: `rotate(${l.tilt}deg)` }}><SamplePhone look={l.look} size="look" /></div>
                  <h3 className="display">{l.name}</h3>
                  <p>{l.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="ld-section ld-final" aria-labelledby="final-title">
          <span lang="ja" aria-hidden="true" className="ld-tate ld-tate-final">むすぶ</span>
          <div className="ld-wrap ld-final-grid">
            <div className="ld-final-copy">
              <h2 id="final-title" className="display">Tie your first knot</h2>
              <p>Claim your link, add a shop item, a tip jar or a group order, and share it today.</p>
              <ClaimLink id="claim-bottom" />
            </div>
            <div className="ld-final-art" aria-hidden="true"><img src="/art/v3landing-14.svg" alt="" width={1440} height={480} /></div>
          </div>
        </section>
      </main>

      <footer className="ld-foot">
        <div className="ld-foot-brand">
          <span className="ld-brand"><span lang="ja" className="ld-pill light">つなぐ</span><span className="display ld-word">Tsunagu</span></span>
          <span>One link. Every way to get paid. Payments run on the Fiber Network, on CKB.</span>
        </div>
        <nav aria-label="Footer" className="ld-foot-links">
          <a href="#ways">Ways to get paid</a><a href="#waits">Money that waits</a><a href="#looks">Looks</a><Link href="/start">Claim your link</Link>
        </nav>
        <span className="ld-foot-note">Names and amounts on this page are examples.</span>
      </footer>
    </div>
  );
}
