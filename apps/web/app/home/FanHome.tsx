import Link from "next/link";
import { formatAmount, formatTotals, sumByAsset } from "@tsunagu/core";
import { heldForFan } from "@/lib/campaigns";
import { supportedCreators, waitingForFan } from "@/lib/fan";
import { ICONS as HOME } from "../_boards/C_EmptyHome";
import { FanNav } from "../_ui/FanNav";
import { BLOCK_ICON } from "../_ui/kindIcons";
import { LocalTime } from "../_ui/LocalTime";
import { SceneImg, tileVar } from "../_ui/SceneArt";
import { Svg } from "../_ui/Svg";
import { FanName } from "./FanName";
import { SignOut } from "./SignOut";
import "./builder.css";

const SCENE = "/art/boardcemptyhome-1.svg";

type Row = { href: string; testId: string; icon: string; tint: string; title: string; sub: string };

function FanRow({ href, testId, icon, tint, title, sub }: Row) {
  return (
    <Link href={href} className="step press" data-testid={testId}>
      <span className="num" style={{ background: tint }}><Svg svg={icon} /></span>
      <span className="grow"><strong>{title}</strong><span className="sub">{sub}</span></span>
      <Svg svg={HOME[3] as string} />
    </Link>
  );
}

/**
 * A fan's home (ADR-170): what they bought, what is held or on its way, their pocket and the creators
 * they support. None of a creator's tools; making a page is an explicit offer at the foot.
 */
export async function FanHome({ user }: { user: { id: string; displayName: string } }) {
  const [creators, held, waiting] = await Promise.all([supportedCreators(user.id), heldForFan(user.id), waitingForFan(user.id)]);
  const heldTotal = sumByAsset([...held.map((h) => ({ assetId: h.assetId, amount: BigInt(h.paid) })), ...waiting.map((w) => ({ assetId: w.assetId, amount: BigInt(w.amount) }))]);
  const pending = held.length + waiting.length;
  const name = user.displayName.trim();
  return (
    <div className="phone wide" data-testid="fan-home-page">
      <header className="home-scene" style={tileVar(SCENE)}>
        <SceneImg art={SCENE} />
        <Link href="/home" aria-label="つなぐ, Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <span lang="ja" aria-hidden="true" className="scene-tate">ようこそ</span>
      </header>
      <main className="pocket-body dash" style={{ borderTop: 0 }}>
        <div className="home-title">
          <h1 className="display" style={{ margin: 0, fontSize: 24, lineHeight: 1.25 }}>{name ? `Hi, ${name}!` : "Welcome!"}</h1>
          <p className="sub" style={{ margin: 0, fontSize: 13.5 }}>Everything you bought and support, in one place.</p>
        </div>
        {creators.length > 0 && (
          <section className="card fan-home" aria-labelledby="fan-creators-title" data-testid="fan-creators">
            <h2 id="fan-creators-title" className="display">{creators.length === 1 ? `You support ${creators[0]?.name}` : "Creators you support"}</h2>
            <div className="fan-home-links">
              {creators.map((c, i) => (
                <Link key={c.handle} href={`/${c.handle}`} className={i === 0 ? "btn long press" : "btn second plain press"}>Back to {c.name}&apos;s page</Link>
              ))}
            </div>
          </section>
        )}
        {waiting.length > 0 && (
          <section className="card" aria-labelledby="fan-waiting-title" data-testid="fan-waiting">
            <h2 id="fan-waiting-title" className="label">On its way</h2>
            {waiting.map((w) => (
              <div key={w.id} className="kv" style={{ alignItems: "flex-start" }}>
                <span>{w.what} for {w.creator}<span className="sub" style={{ display: "block" }}>Waits for {w.creator} to come online{w.returnsAt ? <>; released back to you if not accepted by <LocalTime iso={w.returnsAt} /></> : ""}</span></span>
                <strong>{formatAmount(BigInt(w.amount), w.assetId)}</strong>
              </div>
            ))}
          </section>
        )}
        <nav aria-label="Your things" className="home-tools">
          <FanRow href="/purchases" testId="fan-purchases" icon={BLOCK_ICON.shop_item} tint="var(--yuzu-light)" title="My purchases" sub="Orders, unlocks, answers, chapters and bills" />
          <FanRow href="/activity" testId="fan-activity" icon={BLOCK_ICON.tip} tint="var(--white)" title="My activity" sub="Every payment you made, with its receipt" />
          <FanRow href="/pocket/held" testId="fan-held" icon={BLOCK_ICON.group_order} tint="var(--fuji-light)" title="Held and on its way"
            sub={pending ? `${formatTotals(heldTotal)} in ${pending} ${pending === 1 ? "thing" : "things"} · none of it sent yet` : "Nothing held right now"} />
          <FanRow href="/pocket" testId="fan-pocket" icon={HOME[6] as string} tint="var(--matcha-light)" title="My pocket" sub="Your balance, receipts and adding money" />
          <FanRow href="/clubs" testId="fan-clubs" icon={BLOCK_ICON.membership} tint="var(--sakura-light)" title="My clubs" sub="Memberships and renewals" />
          <FanRow href="/settle" testId="fan-settle" icon={BLOCK_ICON.tip} tint="var(--white)" title="Settle up with friends" sub="Shared tabs, paid from your pocket" />
        </nav>
        <FanName initial={user.displayName} />
        <section className="card" aria-labelledby="become-creator-title" data-testid="become-creator">
          <h2 id="become-creator-title" className="label">Want to get paid too?</h2>
          <p className="lead" style={{ margin: 0 }}>Make your own page: tips, a shop, group orders and more, on one link. Your pocket and purchases stay as they are.</p>
          <Link href="/start?creator=1" className="btn second press">Become a creator</Link>
        </section>
        <div className="home-foot"><SignOut /></div>
      </main>
      <FanNav current="home" />
    </div>
  );
}
