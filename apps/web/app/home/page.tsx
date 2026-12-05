import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, sum } from "drizzle-orm";
import { formatCkb, themeOf } from "@tsunagu/core";
import { paymentRequests, users } from "@tsunagu/db";
import { listBlocks } from "@/lib/blocks";
import { campaignView, liveCampaignIds } from "@/lib/campaigns";
import { activePocket } from "@/lib/payments";
import { currentUser, db } from "@/lib/server";
import { ICONS as HOME } from "../_boards/C_EmptyHome";
import { CreatorNav } from "../_ui/CreatorNav";
import { Svg } from "../_ui/Svg";
import { BlockList } from "./BlockList";
import { CopyLink } from "./CopyLink";
import { SignOut } from "./SignOut";

export const metadata: Metadata = { title: "Your page" };

const LOOK_NAME = { sticker: "Sticker", mochi: "Mochi", notebook: "Notebook" } as const;

/** The creator's home: a welcome with three steps (C_EmptyHome), then their blocks (V3Builder). */
export default async function HomePage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (!user.handle) redirect("/start");
  const [blocks, pocket, [earned], [profile]] = await Promise.all([
    listBlocks(user.id, { liveOnly: false }),
    activePocket(user.id),
    db.select({ total: sum(paymentRequests.assetAmount) }).from(paymentRequests).where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "paid"))),
    db.select({ theme: users.theme }).from(users).where(eq(users.id, user.id)),
  ]);
  const orders = (await Promise.all((await liveCampaignIds(user.id)).map((id) => campaignView(id)))).filter((o) => o !== null);
  const name = user.displayName || user.handle;
  const total = BigInt(earned?.total ?? "0");
  const steps = [
    { done: blocks.length > 0 || orders.length > 0, title: "Add your first block", detail: "A tip jar takes a minute", href: "/home/add", icon: HOME[2] },
    { done: Boolean(pocket), title: "Set up your pocket", detail: "Where your money arrives, straight to you", href: "/pocket", icon: HOME[6] },
  ];
  return (
    <div className="phone">
      <header className="home-scene">
        <img src="/art/boardcemptyhome-1.svg" alt="" />
        <Link href={`/${user.handle}`} aria-label="Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <Link href="/look" aria-label="Change your look" className="round-btn press top-right"><Svg svg={HOME[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="scene-tate">ようこそ</span>
      </header>
      <main className="pocket-body" style={{ borderTop: 0 }}>
        <div>
          <h1 className="display" style={{ margin: 0, fontSize: 24, lineHeight: 1.25 }}>{blocks.length || orders.length ? "My page" : `Welcome, ${name}!`}</h1>
          <p className="sub" style={{ margin: 0, fontSize: 13.5 }}>
            Your page is live at <Link href={`/${user.handle}`} data-testid="my-link">tsunagu/{user.handle}</Link> · {LOOK_NAME[themeOf(profile?.theme)]} look
          </p>
        </div>
        <div className="earned">
          <span className="dot"><Svg svg={HOME[1]} /></span>
          <span className="grow"><strong>Earned so far</strong><span className="sub">{total > 0n ? "Paid and in your pocket" : "Your first payment will show up here."}</span></span>
          <span className="display" data-testid="earned">{formatCkb(total)} CKB</span>
        </div>
        {steps.some((s) => !s.done) && (
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s.title}>
                <Link href={s.href} className={`step press${s.done ? " done" : ""}`}>
                  <span className="num">{s.done ? "✓" : i + 1}</span>
                  <span className="grow"><strong>{s.title}</strong><span className="sub">{s.done ? "Done" : s.detail}</span></span>
                  <Svg svg={HOME[3]} />
                </Link>
              </li>
            ))}
          </ol>
        )}
        {orders.length > 0 && (
          <section className="block-list" aria-labelledby="orders-title">
            <h2 id="orders-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Group orders</h2>
            <ol>{orders.map((o) => (
              <li key={o.id}><Link href={`/home/orders/${o.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-order">
                <span className="grow"><strong>{o.title}</strong><span className="sub">{o.joined} of {o.target} joined · {formatCkb(BigInt(o.unitPrice))} CKB each</span></span>
                <span className="stamp">{o.status === "filled" ? "Full" : o.status === "open" ? "Open" : o.status === "closing" ? "Refund" : "Charging"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {blocks.length > 0 && <BlockList blocks={blocks.map((b) => ({ id: b.id, title: b.title, status: b.status, from: b.config.amounts[0]?.toString() ?? null }))} />}
        <CopyLink handle={user.handle} icon={HOME[4]} />
        <div className="note-row" style={{ background: "var(--fuji-light)", alignItems: "flex-start" }}>
          <Svg svg={HOME[8]} />
          <p>When someone pays while your app is closed, it waits for you. Open the app within its time limit to accept it, or it goes back to them by itself.</p>
        </div>
        <SignOut />
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}
