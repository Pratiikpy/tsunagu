import type { Metadata } from "next";
import { SitePage, SiteSection } from "../_landing/SiteChrome";
import { ProofClip } from "./ProofClip";
import "./proof.css";

export const metadata: Metadata = {
  title: "See it work: real recordings of Tsunagu",
  description: "Fourteen short recordings of the real app, each a whole payment flow: a page, a pocket, tips, group orders, paid questions, a shop, a club, unlocks, invoices, settling up, pay-as-you-listen and split earnings.",
  openGraph: { siteName: "Tsunagu", type: "website", title: "14 ways to get paid. All working.", description: "Real recordings of Tsunagu, start to finish: a fan pays, the money lands.", images: [{ url: "/proof/og.jpg", width: 1200, height: 630, alt: "Fourteen ways to get paid with Tsunagu, all working: real recordings" }] },
  twitter: { card: "summary_large_image", site: "@usetsunagu", title: "14 ways to get paid. All working.", description: "Real recordings of Tsunagu, start to finish: a fan pays, the money lands.", images: ["/proof/og.jpg"] },
};

/** The public CKB testnet transaction that opened the creator's pocket in the recording (film footage, 15 Dec). */
const POCKET_TX = "0xff9676e966682facb55841f12da3b79779f2ba452c2b06a2440547e0dc9d247e";

type Clip = { file: string; title: string; body: string; phone: string; bg: string; faster?: boolean };

/** Cut from one continuous recording of two phones (apps/web/film/record.spec.ts); waits are sped up and say so. */
const CLIPS: readonly Clip[] = [
  { file: "1-page", title: "A page in under a minute", body: "Hana claims her link, makes a passkey with her screen lock, picks a look and adds a tip jar.", phone: "Creator's phone", bg: "var(--sakura-light)" },
  { file: "2-pocket", title: "Her own pocket", body: "She opens a pocket: her own payment channel, set up once. No seed phrase, nothing to install.", phone: "Creator's phone", bg: "var(--matcha-light)", faster: true },
  { file: "3-tip", title: "A fan pays in seconds", body: "Aiko sends a 10 CKB treat with a note. Hana gets 9.9 CKB and the note lands on her thank-you wall.", phone: "Fan's phone, then creator's", bg: "var(--yuzu-light)" },
  { file: "4-held", title: "Joining holds the money, it doesn't send it", body: "Aiko joins a group order. Her 20 CKB is held in her own pocket, not sent to Hana.", phone: "Fan's phone", bg: "var(--fuji-light)", faster: true },
  { file: "5-filled", title: "It fills, everyone pays together", body: "Three people joined. Hana confirms once and all three are charged at the same moment.", phone: "Fan's, creator's, fan's", bg: "var(--sakura-light)" },
  { file: "6-back", title: "It didn't fill? The money comes back", body: "Hana closes a second order early. Aiko's 15 CKB returns to her pocket by itself. No refund to send.", phone: "Creator's phone, then fan's", bg: "var(--matcha-light)", faster: true },
  { file: "7-ask", title: "A paid question, paid only when answered", body: "Aiko asks a question and her 10 CKB is held. Hana answers, and only then is she paid.", phone: "Fan's, creator's, fan's", bg: "var(--yuzu-light)" },];

/** Cut from the automated end-to-end suite, recorded on a local Fiber network (apps/web/e2e). */
const MORE: readonly Clip[] = [
  { file: "8-shop", title: "A shop, from listing to delivered", body: "Hana lists a sticker pack. Aiko buys two with delivery, pays 9 CKB and follows her order to Delivered. The money lands in Hana's pocket.", phone: "Creator, fan, creator", bg: "var(--sakura-light)", faster: true },
  { file: "9-club", title: "A monthly club", body: "Aiko joins Hana's club for 3 CKB a month. She approves each month with one tap and can stop any time. Each month lands with Hana.", phone: "Creator, fan, creator", bg: "var(--fuji-light)", faster: true },
  { file: "10-unlock", title: "Pay to unlock a file", body: "Hana locks a file behind a price. Aiko pays 3 CKB and it opens on the spot. Hana gets 2.97 CKB.", phone: "Creator, fan, creator", bg: "var(--matcha-light)", faster: true },
  { file: "11-invoice", title: "An invoice, paid from a link", body: "Hana bills a client 6 CKB. The client pays from the link, both get the same receipt, and the money arrives.", phone: "Creator, client, creator", bg: "var(--yuzu-light)", faster: true },
  { file: "12-settle", title: "Friends settle a trip", body: "Friends share a tab and add what each paid. Tsunagu works out who owes whom, and one tap pays 14 CKB to the friend who covered it.", phone: "Three friends", bg: "var(--matcha-light)", faster: true },
  { file: "13-perplay", title: "Pay as you listen", body: "An audio tour charges per chapter, up to a cap the listener sets. Pause, and the paying stops. Each chapter lands with Hana as it plays.", phone: "Creator, listener, creator", bg: "var(--fuji-light)", faster: true },
  { file: "14-split", title: "Earnings split automatically", body: "Hana shares her tip jar with a collaborator. A fan sends a 10 CKB treat and each share lands in its owner's own pocket.", phone: "Creator, fan, collaborator", bg: "var(--sakura-light)", faster: true },
];

const CHECKS = [
  { href: "/hana", title: "Hana's live page", body: "The page from the recording, live now, with its thank-you wall and its group-order record." },
  { href: `https://pudge.explorer.nervos.org/transaction/${POCKET_TX}`, title: "Her pocket on the blockchain", body: "The CKB testnet transaction that opened Hana's pocket in clip 2, on the public explorer." },
  { href: "https://youtu.be/JaTzPh3D4kc", title: "The 3-minute film", body: "The same journey, edited with sound and a story." },
  { href: "https://github.com/Pratiikpy/tsunagu", title: "The code and its tests", body: "Public on GitHub, with 81 end-to-end test files that check every amount against the network." },
] as const;

function ClipCard({ clip: c, n }: { clip: Clip; n: number }) {
  return (
    <li className="proof-card" style={{ background: c.bg }} data-testid="proof-clip">
      <div className="proof-head">
        <span className="proof-num" aria-hidden="true">{n}</span>
        <h3>{c.title}</h3>
      </div>
      <p>{c.body}</p>
      <ProofClip src={`/proof/${c.file}.mp4`} poster={`/proof/${c.file}.jpg`} label={`Recording: ${c.title}`} />
      <div className="proof-tags"><span>{c.phone}</span>{c.faster && <span>Waiting part shown faster</span>}</div>
    </li>
  );
}

/** Proof for a reader with two minutes: what the product does, shown by recordings of it doing it. */
export default function ProofPage() {
  return (
    <SitePage current="/proof" kicker="See it work" tate="しょうこ" bg="var(--fuji-light)"
      title="Every way to get paid, recorded as it happened"
      lede="Fourteen short clips of the real app, each a whole flow from start to finish: Hana sets it up, a buyer pays, and the money lands in Hana's own pocket. Nothing is staged or animated.">
      <SiteSection id="facts" title="What you're watching">
        <ul className="proof-facts">
          <li>14 flows, start to finish</li>
          <li>Clips 1 to 7: public CKB test network</li>
          <li>Clips 8 to 14: automated test suite</li>
          <li>Every payment over Fiber</li>
          <li>Long waits sped up, marked “faster”</li>
        </ul>
      </SiteSection>
      <section id="clips" className="ld-section" aria-labelledby="clips-title">
        <div className="ld-wrap proof-wide">
          <div className="proof-wide-head">
            <h2 id="clips-title" className="display">The main journey, on the public testnet</h2>
            <p>One continuous recording of two phones on 15 Dec 2026, cut into seven steps. Tap a clip to pause it.</p>
          </div>
        <ol className="proof-grid">
          {CLIPS.map((c, i) => <ClipCard key={c.file} clip={c} n={i + 1} />)}
        </ol>
        </div>
      </section>
      <section id="more" className="ld-section" aria-labelledby="more-title">
        <div className="ld-wrap proof-wide">
          <div className="proof-wide-head">
            <h2 id="more-title" className="display">Every other way to get paid</h2>
            <p>Seven more flows, start to finish. These are recorded by the automated test suite on a local Fiber network, with real pockets and real payments.</p>
          </div>
          <ol className="proof-grid">
            {MORE.map((c, i) => <ClipCard key={c.file} clip={c} n={CLIPS.length + i + 1} />)}
          </ol>
        </div>
      </section>
      <SiteSection id="check" title="Check it yourself" intro="Don't take the clips' word for it.">
        <ul className="proof-check">
          {CHECKS.map((c) => {
            const outside = c.href.startsWith("http");
            return (
              <li key={c.href}>
                <a href={c.href} {...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  <strong>{c.title}{outside ? " ↗" : ""}</strong><span>{c.body}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </SiteSection>
    </SitePage>
  );
}
