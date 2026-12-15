import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { INSTANT_WAIT_WORDS } from "@/lib/away-copy";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { assetOf, avatarOf, formatAmount, formatTotals, isZeroTotals, savedTimeZone, sumByAsset, themeOf } from "@tsunagu/core";
import { TotalsLocal, TotalsText } from "../_ui/TotalsText";
import { blocks, campaigns, paymentRequests, users } from "@tsunagu/db";
import { earningsBetween } from "@/lib/money";
import { openAsksFor } from "@/lib/asks";
import { ordersToSend } from "@/lib/shop";
import { campaignView, liveCampaignIds } from "@/lib/campaigns";
import { builderBlocks } from "@/lib/page-blocks";
import { activePocket } from "@/lib/payments";
import { guideResumeNote, pocketOpenState } from "@/lib/onboarding";
import { currentSplit } from "@/lib/splits";
import { currentUser, db } from "@/lib/server";
import { ICONS as HOME } from "../_boards/C_EmptyHome";
import { avatarArt } from "../_ui/CreatorAvatar";
import { CreatorNav } from "../_ui/CreatorNav";
import { RememberTimeZone } from "../_ui/RememberTimeZone";
import { Svg } from "../_ui/Svg";
import { BlockList } from "./BlockList";
import { SceneImg, tileVar } from "../_ui/SceneArt";
import { BLOCK_ICON, TOOL_ICON } from "../_ui/kindIcons";
import { ICONS as SET } from "../_boards/C_Settings";
import { DeskBuilder } from "./DeskBuilder";
import { OrderPane } from "./OrderPane";
import { editorFor } from "./blocks/[id]/editorFor";
import "./builder.css";
import { CopyLink } from "./CopyLink";
import { OverlayLink } from "./OverlayLink";
import { NotifyCard } from "../_ui/NotifyCard";
import { WaitingAlert } from "../_ui/WaitingAlert";
import { SignOut } from "./SignOut";
import { FanHome } from "./FanHome";
import { needsYou } from "@/lib/needs-you";
import { NeedsYou } from "./NeedsYou";
import { LocalTime } from "../_ui/LocalTime";
import { FirstPayment } from "./FirstPayment";
import { purposeLabel } from "@/lib/purposes";

export const metadata: Metadata = { title: "Your page" };

const LOOK_NAME = { sticker: "Sticker", mochi: "Mochi", notebook: "Notebook" } as const;
const SCENE = "/art/boardcemptyhome-1.svg";

/** A cog: the way to settings reads as settings, not as a sun or a theme switch (creator audit B-7). */
const COG = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>';
/** A receipt: settling up shared costs, distinct from the two people of a split (creator audit B-21). */
const RECEIPT = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>';

type ToolProps = { href: string; testId: string; icon: string; tint: string; title: string; sub: string };

/** One of her tools: an icon, its name and what it does, then the way in. */
function ToolRow({ href, testId, icon, tint, title, sub }: ToolProps) {
  return (
    <Link href={href} className="step press" data-testid={testId}>
      <span className="num" style={{ background: tint }}><Svg svg={icon} /></span>
      <span className="grow"><strong>{title}</strong><span className="sub">{sub}</span></span>
      <Svg svg={HOME[3] as string} />
    </Link>
  );
}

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
    const people = shares.length ? [{ name: user.displayName || user.handle || "you", percent: Math.round(rest * 100) / 100 }, ...shares.map((s) => ({ name: s.name, percent: s.percent }))] : [];
    return { selected, editor: order ? <OrderPane order={order} split={people} /> : null };
  }
  return { selected, editor: await editorFor(user, selected.id) };
}

/** The creator's home: a welcome with three steps (C_EmptyHome), then their blocks (V3Builder); on a desktop, the page builder (S_DeskBuilder). */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ block?: string; saved?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  // A fan (no page of their own, ADR-170) gets their own home: purchases, holds, pocket.
  if (!user.handle) return <FanHome user={user} />;
  // Every block on her page, in its order: the phone's list and the desktop builder show the same.
  const [pocket, helper, pocketState, earnedRows, [profile], deskBlocks, resumeNote] = await Promise.all([
    activePocket(user.id),
    activePocket(user.id, "helper"),
    pocketOpenState(user.id),
    earningsBetween(user.id),
    db.select({ theme: users.theme, avatar: users.avatar, notifyPrefs: users.notifyPrefs, bio: users.bio }).from(users).where(eq(users.id, user.id)),
    builderBlocks(user.id),
    guideResumeNote(user.id),
  ]);
  const query = await searchParams;
  const desk = deskBlocks.length > 0 ? await builderEditor(user, deskBlocks, query.block) : null;
  const orders = (await Promise.all((await liveCampaignIds(user.id)).map((id) => campaignView(id)))).filter((o): o is NonNullable<typeof o> => o !== null && o.kind !== "ask");
  const [shopOrders, questions] = await Promise.all([ordersToSend(user.id), openAsksFor(user.id)]);
  const toSend = shopOrders.filter((o) => o.status === "new").length;
  const hasShop = deskBlocks.some((b) => b.type === "shop_item");
  // Her first earning, celebrated for its first week (creator audit P2-22).
  const firstEarning = earnedRows.length > 0 ? earnedRows.reduce((a, b) => (a.at <= b.at ? a : b)) : null;
  const firstToCelebrate = firstEarning && Date.now() - firstEarning.at.getTime() < 7 * 86_400_000 ? firstEarning : null;
  const needs = needsYou({ asks: questions, orders, ordersToSend: toSend, now: Date.now() });
  // Group orders and goals that finished leave the page and the builder; they stay findable here (creator audit P2-16).
  const finished = await db.select({ id: campaigns.id, kind: campaigns.kind, status: campaigns.status, title: blocks.title, at: campaigns.updatedAt })
    .from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.userId, user.id), inArray(campaigns.kind, ["group_order", "goal"]), inArray(campaigns.status, ["complete", "refunded"])))
    .orderBy(desc(campaigns.updatedAt)).limit(5);
  // Rendered once (a second copy would double the accept buttons): at the top on a phone, and moved
  // above the builder on a desktop by CSS order, never below the fold.
  const needsBlock = <><WaitingAlert userId={user.id} read={{ asks: questions, orders }} /><NeedsYou rows={needs} /></>;
  const hasBlocks = deskBlocks.length > 0;
  const name = user.displayName || user.handle;
  // Someone who came to pay a creator and has no page of their own yet: Home leads with what a fan
  // needs, and making a page is the second offer (visual audit P2 #21).
  const [supported] = hasBlocks || orders.length ? [] : await db.select({ handle: users.handle, name: users.displayName })
    .from(paymentRequests).innerJoin(users, eq(users.id, paymentRequests.payeeUserId))
    .where(and(eq(paymentRequests.payerUserId, user.id), inArray(paymentRequests.status, ["paid", "held", "waiting"])))
    .orderBy(desc(paymentRequests.updatedAt)).limit(1);
  const fanOf = supported?.handle && supported.handle !== user.handle ? { handle: supported.handle, name: supported.name || supported.handle } : null;
  // What she earned, per asset (RUSD is never added to CKB): what reached her less collaborators'
  // split shares, the same figure Money and Stats show.
  const total = sumByAsset(earnedRows);
  const shared = sumByAsset(earnedRows.map((r) => ({ assetId: r.assetId, amount: r.sharedOut })));
  const earnedNote = isZeroTotals(total) ? "Your first payment will show up here."
    : isZeroTotals(shared) ? "Paid to you, after Tsunagu's fee" : `After Tsunagu's fee and ${formatTotals(shared)} in split shares`;
  const steps = [
    { done: hasBlocks || orders.length > 0, title: fanOf ? "Make your own page too" : "Add your first block", detail: fanOf ? "Add a tip jar or a shop item when you like" : "A tip jar takes a minute", href: "/home/add", icon: HOME[2] },
    // Done only when the pocket really has a ready channel: a failed opening leaves a pocket row behind.
    // If the hub can't say just now, the row stands in rather than asking someone with a pocket to set one up.
    { done: pocketState === "open" || (pocketState === "unknown" && Boolean(pocket)), title: "Set up your pocket", detail: resumeNote ?? "Where your money arrives, straight to you", href: "/start/pocket", icon: HOME[6] },
    // A page that shows a name and a line about her, not the raw link name (visual audit P2 #20, ADR-113).
    { done: Boolean(profile?.bio) || (Boolean(user.displayName) && user.displayName !== user.handle), title: "Your name and picture", detail: "What fans see at the top of your page", href: "/home/settings/profile?from=home", icon: HOME[0] },
  ];
  return (
    <div className={`phone wide${desk ? " has-builder" : ""}`}>
      {!savedTimeZone(profile?.notifyPrefs) && <RememberTimeZone />}
      <header className="home-scene" style={tileVar(SCENE)}>
        <SceneImg art={SCENE} />
        <Link href={`/${user.handle}`} aria-label="つなぐ, Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <Link href="/home/settings" aria-label="Settings" title="Settings" className="round-btn press top-right"><Svg svg={COG} /></Link>
        <span lang="ja" aria-hidden="true" className="scene-tate">ようこそ</span>
      </header>
      <main className="pocket-body dash" style={{ borderTop: 0 }}>
        {desk && (
          // The desktop builder mounts here at 1100 px and wider; until it does, its frame holds the space.
          <div className="desk-slot">
            <div className="desk-skeleton" aria-hidden="true"><span /><span /><span /></div>
            <DeskBuilder handle={user.handle} lookName={LOOK_NAME[themeOf(profile?.theme)]} avatarSvg={avatarArt(avatarOf(profile?.avatar))}
              blocks={deskBlocks} selectedId={desk.selected?.id ?? null} editor={desk.editor}
              earned={<TotalsText totals={total} />} earnedNote={earnedNote} />
          </div>
        )}
        <div className="home-title">
          <h1 className="display" style={{ margin: 0, fontSize: 24, lineHeight: 1.25 }}>{hasBlocks || orders.length ? "My page" : `Welcome, ${name}!`}</h1>
          <p className="sub" style={{ margin: 0, fontSize: 13.5 }}>
            Your page is live at <Link href={`/${user.handle}`} data-testid="my-link">tsunagu/{user.handle}</Link> · <Link href="/look?from=home" data-testid="look-link">{LOOK_NAME[themeOf(profile?.theme)]} look</Link>
          </p>
        </div>
        {fanOf && (
          <section className="card fan-home" aria-labelledby="fan-home-title" data-testid="fan-home">
            <h2 id="fan-home-title" className="display">You&apos;re supporting {fanOf.name}</h2>
            <p className="sub">Your pocket, your clubs and every receipt are kept here.</p>
            <div className="fan-home-links">
              <Link href={`/${fanOf.handle}`} className="btn long press">Back to {fanOf.name}&apos;s page</Link>
              <Link href="/pocket" className="btn second plain press">My pocket and receipts</Link>
              <Link href="/clubs" className="see-all">My clubs and renewals</Link>
            </div>
          </section>
        )}
        {/* Money waiting for her (C_Accept), or going back soon (C_Expiring), then what only she can do. */}
        <div className="phone-needs">{needsBlock}</div>
        {query.saved === "profile" && <p className="note-row ok saved-note" role="status" data-testid="profile-saved">Your name and picture are saved: fans see them at the top of your page.</p>}
        {firstToCelebrate && <FirstPayment handle={user.handle} amount={formatAmount(firstToCelebrate.amount, assetOf(firstToCelebrate.assetId))} what={purposeLabel(firstToCelebrate.purpose)} />}
        <div className="earned">
          <span className="dot"><Svg svg={HOME[1]} /></span>
          <span className="grow"><strong>Earned so far</strong><span className="sub" data-testid="earned-note">{earnedNote}</span></span>
          <span className="earned-figure"><span className="display earned-total" data-testid="earned"><TotalsText totals={total} /></span><span className="sub earned-local"><TotalsLocal totals={total} /></span></span>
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
        {hasBlocks && <div className="home-blocks"><BlockList blocks={deskBlocks} /></div>}
        {finished.length > 0 && (
          <details className="card finished-orders" data-testid="finished-orders">
            <summary><strong>Finished group orders and goals</strong> <span className="sub">· {finished.length === 5 ? "the latest 5" : finished.length}</span></summary>
            <ul>{finished.map((f) => (
              <li key={f.id}><Link href={`/home/orders/${f.id}`}>{f.title}</Link> <span className="sub">{f.kind === "goal" ? "Goal" : "Group order"} · {f.status === "complete" ? "everyone charged" : "refunded"} · <LocalTime iso={f.at.toISOString()} style="date" /></span></li>
            ))}</ul>
            <Link href="/money" className="see-all">All of them in Money</Link>
          </details>
        )}
        {/* Her tools, each with what it does in a line, like every other row here (visual audit P2 #7). */}
        <nav aria-label="Your tools" className="home-tools">
          {hasShop && <ToolRow href="/home/shop-orders" testId="orders-to-send" icon={BLOCK_ICON.shop_item} tint="var(--matcha-light)"
            title={toSend ? `Orders to send · ${toSend}` : "Orders to send"} sub={toSend ? "Paid and waiting for you to send" : "Nothing waiting to be sent"} />}
          <ToolRow href="/home/supporters" testId="supporters-link" icon={BLOCK_ICON.tip} tint="var(--sakura-light)" title="Your supporters" sub="Who comes back, and their levels" />
          <ToolRow href="/home/split" testId="split-link" icon={BLOCK_ICON.group_order} tint="var(--yuzu-light)" title="Split earnings" sub="Share sales with people you make things with" />
          <ToolRow href="/home/invoices" testId="invoices-link" icon={TOOL_ICON.invoice} tint="var(--matcha-light)" title="Invoices" sub="Bills for clients, each with its own pay link" />
          <ToolRow href="/settle" testId="settle-link-home" icon={RECEIPT} tint="var(--yuzu-light)" title="Settle up with friends" sub="Share costs on a trip or at home, then pay for real" />
          <ToolRow href="/helper" testId="helper-link" icon={SET[10] as string} tint="var(--fuji-light)" title="Keep paid while away" sub="Accept payments while your phone is off" />
          <CopyLink handle={user.handle} icon={HOME[4]} />
          <ToolRow href="/home/settings" testId="settings-link" icon={COG} tint="var(--washi)" title="Settings" sub="Your name, page look, notifications and backup" />
        </nav>
        <NotifyCard />
        {/* The stream overlay shows treats: offered once there is a tip jar, not on day one (creator audit P2-23). */}
        {deskBlocks.some((b) => b.type === "tip") && <OverlayLink handle={user.handle} />}
        {/* Only while nothing takes payments for her: a helper accepts them, so the warning would be wrong (creator audit B-11). */}
        {!helper && (
          <div className="note-row" style={{ background: "var(--fuji-light)", alignItems: "flex-start" }}>
            <Svg svg={HOME[8]} />
            <p data-testid="away-note">Paid while Tsunagu is closed? A tip, sale or club month waits {INSTANT_WAIT_WORDS} for you, then goes back to the fan. Turn on notifications, or <Link href="/helper">set up a helper</Link> to take them while you&apos;re away.</p>
          </div>
        )}
        <div className="home-foot"><SignOut /></div>
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}
