import type { Metadata } from "next";
import { SitePage, SiteSection } from "../_landing/SiteChrome";
import { ProofClip } from "./ProofClip";
import "./proof.css";

export const metadata: Metadata = {
  title: "See it work: real recordings of Tsunagu",
  description: "Seven short clips of the real app making real payments on the public CKB test network: a page in a minute, a pocket, a treat, a group order held, filled and refunded, and a paid question.",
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
  { file: "7-ask", title: "A paid question, paid only when answered", body: "Aiko asks a question and her 10 CKB is held. Hana answers, and only then is she paid.", phone: "Fan's, creator's, fan's", bg: "var(--yuzu-light)" },
];

const CHECKS = [
  { href: "/hana", title: "Hana's live page", body: "The page from the recording, live now, with its thank-you wall and its group-order record." },
  { href: `https://pudge.explorer.nervos.org/transaction/${POCKET_TX}`, title: "Her pocket on the blockchain", body: "The CKB testnet transaction that opened Hana's pocket in clip 2, on the public explorer." },
  { href: "https://youtu.be/JaTzPh3D4kc", title: "The 3-minute film", body: "The same journey, edited with sound and a story." },
  { href: "https://github.com/Pratiikpy/tsunagu", title: "The code and its tests", body: "Public on GitHub, with 81 end-to-end test files that check every amount against the network." },
] as const;

/** Proof for a reader with two minutes: what the product does, shown by recordings of it doing it. */
export default function ProofPage() {
  return (
    <SitePage current="/proof" kicker="See it work" tate="しょうこ" bg="var(--fuji-light)"
      title="Real payments, recorded as they happened"
      lede="Seven short clips of the real app on the public CKB test network. Each one is cut from a single continuous recording of two phones, Hana who sells stickers and Aiko who buys them. Nothing is staged or animated.">
      <SiteSection id="facts" title="What you're watching">
        <ul className="proof-facts">
          <li>Recorded 15 Dec 2026</li>
          <li>Public CKB test network</li>
          <li>Every payment over Fiber</li>
          <li>Long waits sped up, marked “faster”</li>
        </ul>
      </SiteSection>
      <section id="clips" className="ld-section" aria-labelledby="clips-title">
        <div className="ld-wrap proof-wide">
          <div className="proof-wide-head">
            <h2 id="clips-title" className="display">The whole journey, in seven clips</h2>
            <p>Follow them in order. Tap a clip to pause it.</p>
          </div>
        <ol className="proof-grid">
          {CLIPS.map((c, i) => (
            <li key={c.file} className="proof-card" style={{ background: c.bg }} data-testid="proof-clip">
              <div className="proof-head">
                <span className="proof-num" aria-hidden="true">{i + 1}</span>
                <h3>{c.title}</h3>
              </div>
              <p>{c.body}</p>
              <ProofClip src={`/proof/${c.file}.mp4`} poster={`/proof/${c.file}.jpg`} label={`Recording: ${c.title}`} />
              <div className="proof-tags"><span>{c.phone}</span>{c.faster && <span>Waiting part shown faster</span>}</div>
            </li>
          ))}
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
