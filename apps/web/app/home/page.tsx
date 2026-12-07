import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, sum } from "drizzle-orm";
import { avatarOf, formatAmount, formatCkb, formatTotals, isZeroTotals, savedTimeZone, sumByAsset, themeOf } from "@tsunagu/core";
import { paymentRequests, users } from "@tsunagu/db";
import { listBlocks } from "@/lib/blocks";
import { openAsksFor } from "@/lib/asks";
import { LocalTime } from "../_ui/LocalTime";
import { listAskBlocks } from "@/lib/blocks";
import { listUnlockBlocks } from "@/lib/unlocks";
import { listShopBlocks, ordersToSend } from "@/lib/shop";
import { listMembershipBlocks, memberCount } from "@/lib/memberships";
import { listMeteredBlocks } from "@/lib/metered";
import { listApiBlocks } from "@/lib/api-access";
import { campaignView, liveCampaignIds } from "@/lib/campaigns";
import { builderBlocks } from "@/lib/page-blocks";
import { activePocket } from "@/lib/payments";
import { currentSplit } from "@/lib/splits";
import { currentUser, db } from "@/lib/server";
import { ICONS as HOME } from "../_boards/C_EmptyHome";
import { avatarArt } from "../_ui/CreatorAvatar";
import { CreatorNav } from "../_ui/CreatorNav";
import { RememberTimeZone } from "../_ui/RememberTimeZone";
import { Svg } from "../_ui/Svg";
import { BlockList } from "./BlockList";
import { DeskBuilder } from "./DeskBuilder";
import { OrderPane } from "./OrderPane";
import { editorFor } from "./blocks/[id]/editorFor";
import "./builder.css";
import { CopyLink } from "./CopyLink";
import { OverlayLink } from "./OverlayLink";
import { NotifyCard } from "../_ui/NotifyCard";
import { WaitingAlert } from "../_ui/WaitingAlert";
import { SignOut } from "./SignOut";

export const metadata: Metadata = { title: "Your page" };

const LOOK_NAME = { sticker: "Sticker", mochi: "Mochi", notebook: "Notebook" } as const;

/**
 * The block being edited in the desktop builder: the one asked for, else the first. A running
 * group order or goal shows its fixed terms; every other block its own editor.
 */
async function builderEditor(user: { id: string; handle: string | null; displayName: string }, blocks: Awaited<ReturnType<typeof builderBlocks>>, asked: string | undefined) {
  const selected = blocks.find((b) => b.id === asked) ?? blocks[0] ?? null;
  if (!selected) return { selected: null, editor: null };
  if (selected.campaign) {
    const [order, split] = await Promise.all([campaignView(selected.campaign.id), currentSplit(user.id)]);
    const shares = split.blockIds.includes(selected.id) ? split.recipients : [];
    const rest = 100 - shares.reduce((s, r) => s + r.percent, 0);
    const people = shares.length ? [{ handle: user.handle ?? "you", percent: Math.round(rest * 100) / 100 }, ...shares] : [];
    return { selected, editor: order ? <OrderPane order={order} split={people} /> : null };
  }
  return { selected, editor: await editorFor(user, selected.id) };
}

/** The creator's home: a welcome with three steps (C_EmptyHome), then their blocks (V3Builder); on a desktop, the page builder (S_DeskBuilder). */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ block?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (!user.handle) redirect("/start");
  const [blocks, pocket, earnedRows, [profile], deskBlocks] = await Promise.all([
    listBlocks(user.id, { liveOnly: false }),
    activePocket(user.id),
    db.select({ assetId: paymentRequests.assetId, total: sum(paymentRequests.assetAmount) }).from(paymentRequests).where(and(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.status, "paid"))).groupBy(paymentRequests.assetId),
    db.select({ theme: users.theme, avatar: users.avatar, notifyPrefs: users.notifyPrefs }).from(users).where(eq(users.id, user.id)),
    builderBlocks(user.id),
  ]);
  const desk = deskBlocks.length > 0 ? await builderEditor(user, deskBlocks, (await searchParams).block) : null;
  const orders = (await Promise.all((await liveCampaignIds(user.id)).map((id) => campaignView(id)))).filter((o): o is NonNullable<typeof o> => o !== null && o.kind !== "ask");
  const [askBlocks, unlocks, shop, shopOrders, questions] = await Promise.all([listAskBlocks(user.id, { liveOnly: false }), listUnlockBlocks(user.id, { liveOnly: false }), listShopBlocks(user.id, { liveOnly: false }), ordersToSend(user.id), openAsksFor(user.id)]);
  const toSend = shopOrders.filter((o) => o.status === "new").length;
  const stories = await listMeteredBlocks(user.id, { liveOnly: false });
  const apis = await listApiBlocks(user.id, { liveOnly: false });
  const clubs = await Promise.all((await listMembershipBlocks(user.id, { liveOnly: false })).map(async (b) => ({ ...b, members: await memberCount(b.id) })));
  const name = user.displayName || user.handle;
  // What reached her, per asset: RUSD is never added to CKB.
  const total = sumByAsset(earnedRows.map((r) => ({ assetId: r.assetId, amount: BigInt(r.total ?? "0") })));
  const steps = [
    { done: blocks.length > 0 || orders.length > 0 || askBlocks.length > 0 || unlocks.length > 0 || shop.length > 0 || clubs.length > 0 || stories.length > 0, title: "Add your first block", detail: "A tip jar takes a minute", href: "/home/add", icon: HOME[2] },
    { done: Boolean(pocket), title: "Set up your pocket", detail: "Where your money arrives, straight to you", href: "/pocket", icon: HOME[6] },
  ];
  return (
    <div className={`phone wide${desk ? " has-builder" : ""}`}>
      {!savedTimeZone(profile?.notifyPrefs) && <RememberTimeZone />}
      <header className="home-scene">
        <img src="/art/boardcemptyhome-1.svg" alt="" />
        <Link href={`/${user.handle}`} aria-label="つなぐ, Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <Link href="/home/settings" aria-label="Settings" className="round-btn press top-right"><Svg svg={HOME[0]} /></Link>
        <span lang="ja" aria-hidden="true" className="scene-tate">ようこそ</span>
      </header>
      <main className="pocket-body dash" style={{ borderTop: 0 }}>
        {desk && (
          // The desktop builder mounts here at 1100 px and wider; until it does, its frame holds the space.
          <div className="desk-slot">
            <div className="desk-skeleton" aria-hidden="true"><span /><span /><span /></div>
            <DeskBuilder handle={user.handle} lookName={LOOK_NAME[themeOf(profile?.theme)]} avatarSvg={avatarArt(avatarOf(profile?.avatar))}
              blocks={deskBlocks} selectedId={desk.selected?.id ?? null} editor={desk.editor} />
          </div>
        )}
        <div className="home-title">
          <h1 className="display" style={{ margin: 0, fontSize: 24, lineHeight: 1.25 }}>{blocks.length || orders.length || askBlocks.length || unlocks.length || shop.length || clubs.length || stories.length ? "My page" : `Welcome, ${name}!`}</h1>
          <p className="sub" style={{ margin: 0, fontSize: 13.5 }}>
            Your page is live at <Link href={`/${user.handle}`} data-testid="my-link">tsunagu/{user.handle}</Link> · {LOOK_NAME[themeOf(profile?.theme)]} look
          </p>
        </div>
        {/* Money waiting for her (C_Accept), or going back soon (C_Expiring). */}
        <WaitingAlert userId={user.id} read={{ asks: questions, orders }} />
        <div className="earned">
          <span className="dot"><Svg svg={HOME[1]} /></span>
          <span className="grow"><strong>Earned so far</strong><span className="sub">{!isZeroTotals(total) ? "Paid and in your pocket" : "Your first payment will show up here."}</span></span>
          <span className="display" data-testid="earned">{formatTotals(total)}</span>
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
        {questions.length > 0 && (
          <section className="block-list" aria-labelledby="questions-title">
            <h2 id="questions-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Questions to answer</h2>
            <ol>{questions.map((q) => (
              <li key={q.id}><Link href={`/asks/${q.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-question">
                <span className="grow"><strong>{q.question.length > 60 ? `${q.question.slice(0, 60)}…` : q.question}</strong>
                  <span className="sub">{formatAmount(BigInt(q.price), q.assetId)} {q.waiting ? "waiting for you" : "held"} · answer by <LocalTime iso={q.deadline} style="date" /></span></span>
                <span className="stamp">Answer</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {orders.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="orders-title">
            <h2 id="orders-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Group orders and goals</h2>
            <ol>{orders.map((o) => (
              <li key={o.id}><Link href={`/home/orders/${o.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-order">
                <span className="grow"><strong>{o.title}</strong><span className="sub">{o.kind === "goal" && o.targetAmount ? `${formatCkb(BigInt(o.heldAmount))} of ${formatAmount(BigInt(o.targetAmount), o.assetId)} · ${o.joined} supporters` : `${o.joined} of ${o.target} joined · ${formatAmount(BigInt(o.unitPrice), o.assetId)} each`}</span></span>
                <span className="stamp">{o.status === "filled" ? "Full" : o.status === "open" ? "Open" : o.status === "closing" ? "Refund" : "Charging"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {blocks.length > 0 && <div className="home-blocks"><BlockList blocks={blocks.map((b) => ({ id: b.id, title: b.title, status: b.status, from: b.config.amounts[0]?.toString() ?? null }))} /></div>}
        {apis.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="apis-title">
            <h2 id="apis-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Access for apps</h2>
            <ol>{apis.map((b) => (
              <li key={b.id}><Link href={`/home/blocks/${b.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-api-block">
                <span className="grow"><strong>{b.title}</strong><span className="sub">{formatAmount(b.config.pricePerRequest, b.asset)} a request</span></span>
                <span className="stamp">{b.status === "live" ? "On" : "Off"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {stories.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="stories-title">
            <h2 id="stories-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Pay as you go</h2>
            <ol>{stories.map((b) => (
              <li key={b.id}><Link href={`/home/blocks/${b.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-story-block">
                <span className="grow"><strong>{b.title}</strong><span className="sub">{b.config.chapters.length} chapters · {formatAmount(b.config.pricePerChapter, b.asset)} each</span></span>
                <span className="stamp">{b.status === "live" ? "Live" : b.status === "hidden" ? "Hidden" : "Draft"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {clubs.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="clubs-title">
            <h2 id="clubs-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Memberships</h2>
            <ol>{clubs.map((b) => (
              <li key={b.id}><Link href={`/home/blocks/${b.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-club-block">
                <span className="grow"><strong>{b.title}</strong><span className="sub">{formatAmount(b.config.price, b.asset)} a month · {b.members} member{b.members === 1 ? "" : "s"}</span></span>
                <span className="stamp">{b.status === "live" ? "Live" : b.status === "hidden" ? "Hidden" : "Draft"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {shop.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="shop-title">
            <div className="kv"><h2 id="shop-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Shop</h2>
              <Link href="/home/shop-orders" className="see-all" data-testid="orders-to-send">Orders to send{toSend ? ` · ${toSend}` : ""}</Link></div>
            <ol>{shop.map((b) => (
              <li key={b.id}><Link href={`/home/blocks/${b.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-shop-block">
                <span className="grow"><strong>{b.title}</strong><span className="sub">{formatAmount(b.config.price, b.asset)} · {b.config.stock === null ? "no stock limit" : `stock of ${b.config.stock}`}</span></span>
                <span className="stamp">{b.status === "live" ? "Live" : b.status === "hidden" ? "Hidden" : "Draft"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {unlocks.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="unlocks-title">
            <h2 id="unlocks-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Unlocks</h2>
            <ol>{unlocks.map((b) => (
              <li key={b.id}><Link href={`/home/blocks/${b.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-unlock-block">
                <span className="grow"><strong>{b.title}</strong><span className="sub">{formatAmount(b.config.price, b.asset)} · {b.config.fileName || "no file yet"}</span></span>
                <span className="stamp">{b.status === "live" ? "Live" : b.status === "hidden" ? "Hidden" : "Draft"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        {askBlocks.length > 0 && (
          <section className="block-list home-blocks" aria-labelledby="asks-title">
            <h2 id="asks-title" style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>Reply or refund</h2>
            <ol>{askBlocks.map((b) => (
              <li key={b.id}><Link href={`/home/blocks/${b.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="home-ask-block">
                <span className="grow"><strong>{b.title}</strong><span className="sub">{formatAmount(b.config.price, b.asset)} · {b.config.daysToAnswer} days to answer</span></span>
                <span className="stamp">{b.status === "live" ? "Live" : b.status === "hidden" ? "Hidden" : "Draft"}</span>
              </Link></li>
            ))}</ol>
          </section>
        )}
        <Link href="/home/supporters" className="btn second plain" data-testid="supporters-link">Your supporters</Link>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Link href="/home/split" className="btn second plain" data-testid="split-link">Split earnings</Link>
          <Link href="/helper" className="btn second plain" data-testid="helper-link">Helper</Link>
          {desk && shop.length > 0 && <Link href="/home/shop-orders" className="btn second plain desk-only">Orders to send{toSend ? ` · ${toSend}` : ""}</Link>}
        </div>
        <CopyLink handle={user.handle} icon={HOME[4]} />
        <NotifyCard />
        <OverlayLink handle={user.handle} />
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
