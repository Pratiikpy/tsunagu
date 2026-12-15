import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { and, asc, eq } from "drizzle-orm";
import { formatAmount, formatCkb, isFull, linkHost, shopFromPrice, shopPricesVary, trackRecordLine, type Theme } from "@tsunagu/core";
import { blocks as blockTable } from "@tsunagu/db";
import { listAskBlocks, listBlocks } from "@/lib/blocks";
import { listUnlockBlocks } from "@/lib/unlocks";
import { listShopBlocks } from "@/lib/shop";
import { listMembershipBlocks } from "@/lib/memberships";
import { listMeteredBlocks } from "@/lib/metered";
import { campaignView, liveCampaignIds } from "@/lib/campaigns";
import { db } from "@/lib/server";
import { AmountBar } from "../_ui/AmountBar";
import { CreatorAvatar } from "../_ui/CreatorAvatar";
import { Thread } from "../_ui/Thread";
import { ICONS as PAGE } from "../_boards/V3Page";
import { Svg } from "../_ui/Svg";
import { BLOCK_ICON } from "../_ui/kindIcons";
import { findCreator, wallPage, wallTeaser } from "./data";
import { ShareButton } from "./ShareButton";
import { PriceTag } from "../_ui/PriceTag";
import { creatorLowestPriceOf, creatorPriceOf } from "../_ui/creator-price";
import { LocalPrice } from "../_ui/LocalPrice";
import { creatorMetadata } from "@/lib/page-previews";
import { jsonLd, siteOrigin } from "@/lib/preview";
import { trackRecord } from "@/lib/join-details";
import { listLinkBlocks } from "@/lib/links";
import { orderLocalPrices } from "@/lib/order-local-db";
import { orderCreatorPrice } from "@/lib/order-local";
import { CreatorMoney } from "../_ui/CreatorMoney";
import { LINK_ICON } from "../_ui/linkIcons";

type Props = { params: Promise<{ handle: string }> };

/** One block on the page, with its id so the blocks keep the creator's order. */
type Placed = { id: string; node: ReactNode };

/** Notes shown in the desktop wall column (board S_DeskPage); the phone shows the latest one. */
const DESK_WALL_NOTES = 5;

function ago(at: Date): string {
  const min = Math.max(1, Math.round((Date.now() - at.getTime()) / 60_000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** Header art per look (design boards V3Page, S_ThemeMochi, S_ThemeNotebook). */
const SCENE: Record<Theme, string[]> = {
  sticker: ["/art/boardv3page-1.svg", "/art/boardv3page-2.svg"],
  mochi: ["/art/boardsthememochi-1.svg"],
  notebook: ["/art/boardsthemenotebook-1.svg"],
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return creatorMetadata((await params).handle);
}

/** A creator's public page: their live blocks in their order, in the look they chose. */
export default async function CreatorPage({ params }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const [blocks, askBlocks, unlocks, shop, clubs, wall, orderIds] = await Promise.all([listBlocks(c.id, { liveOnly: true }), listAskBlocks(c.id, { liveOnly: true }), listUnlockBlocks(c.id, { liveOnly: true }), listShopBlocks(c.id, { liveOnly: true }), listMembershipBlocks(c.id, { liveOnly: true }), wallTeaser(c.id), liveCampaignIds(c.id)]);
  const [stories, links, recentNotes, order] = await Promise.all([listMeteredBlocks(c.id, { liveOnly: true }), listLinkBlocks(c.id, { liveOnly: true }), wallPage(c.id, null),
    db.select({ id: blockTable.id }).from(blockTable).where(and(eq(blockTable.userId, c.id), eq(blockTable.status, "live"))).orderBy(asc(blockTable.position), asc(blockTable.createdAt))]);
  // Every block in the one order the creator set in her builder, whatever its kind.
  const rank = new Map(order.map((b, i) => [b.id, i]));
  const deskNotes = recentNotes.slice(0, DESK_WALL_NOTES);
  // Each question is its own one-person hold; those are private, not cards on the page.
  const orders = (await Promise.all(orderIds.map((id) => campaignView(id)))).filter((o): o is NonNullable<typeof o> => o !== null && o.kind !== "ask");
  // Orders and goals priced in her own money show that price first, with the amount fixed when they opened (ADR-223).
  const ownMoney = await orderLocalPrices(orders.map((o) => o.blockId));
  const empty = blocks.length === 0 && orders.length === 0 && askBlocks.length === 0 && unlocks.length === 0 && shop.length === 0 && clubs.length === 0 && stories.length === 0 && links.length === 0;
  // Her record as an organizer, from real rows only (ADR-192); nothing for someone who never ran one.
  const record = trackRecordLine(await trackRecord(c.id));
  // Structured data: whose page this is, so search engines show the person (ADR-197).
  const structured = jsonLd({ "@type": "ProfilePage", url: `${siteOrigin()}/${c.handle}`, mainEntity: { "@type": "Person", name: c.name, alternateName: c.handle, ...(c.bio ? { description: c.bio } : {}), url: `${siteOrigin()}/${c.handle}` } });
  return (
    <div className={`phone public-page theme-${c.theme}`} data-theme={c.theme}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structured }} />
      <header className="page-scene">
        {(empty ? ["/art/boardfempty-1.svg", "/art/boardfempty-2.svg"] : SCENE[c.theme]).map((src) => <img key={src} src={src} alt="" />)}
        <Link href="/" aria-label="つなぐ, Tsunagu home" className="home-pill press top-left"><span lang="ja">つなぐ</span></Link>
        <ShareButton name={c.name} icon={PAGE[0]} />
      </header>
      <aside className="page-aside" aria-label="How paying here works" data-testid="desk-aside">
        <div className="page-aside-art">
          <img src="/art/s_deskpage-3.svg" alt="" width={320} height={380} />
          <img src="/art/s_deskpage-4.svg" alt="" width={320} height={380} />
        </div>
        {orders.length > 0 ? (
          <div className="page-aside-card">
            <h2>Money that waits</h2>
            <ul>
              <li>Joining holds your money; it isn&apos;t sent to {c.name} yet.</li>
              <li>Enough people join: everyone is charged together.</li>
              <li>Not enough by the deadline: it comes straight back to your pocket.</li>
            </ul>
          </div>
        ) : (
          <div className="page-aside-card">
            <h2>How paying works</h2>
            <ul>
              <li>Pay from your own pocket in seconds, over the Fiber Network.</li>
              <li>It reaches {c.name} as soon as {c.name} is on Tsunagu; Tsunagu takes 1%.</li>
              <li>Leave a note and it hangs on the thank-you wall.</li>
            </ul>
          </div>
        )}
      </aside>
      <section className="page-head">
        <CreatorAvatar avatar={c.avatar} label={`${c.name}'s picture`} />
        <div className="page-name-row">
          {/* The name she chose; the link stays the handle (no separate line when they're the same). */}
          <h1 className="page-name">{c.name === c.handle ? `tsunagu/${c.handle}` : c.name}</h1>
          {empty && <span className="pill ok">New page</span>}
        </div>
        {c.name !== c.handle && <p className="page-link" data-testid="page-link">tsunagu/{c.handle}</p>}
        {c.bio && <p className="page-bio">{c.bio}</p>}
        {record && <p className="page-record" data-testid="organizer-record"><span className="pill ok">Group orders</span> {record}</p>}
      </section>
      <main className="page-blocks">
        {empty ? (
          <div className="card empty-card" data-testid="page-empty">
            <img src="/art/boardfempty-3.svg" alt="" width={306} height={116} style={{ alignSelf: "center", maxWidth: "100%", height: "auto" }} />
            <h2 className="display" style={{ margin: 0, fontSize: 19, textAlign: "center" }}>Nothing here yet</h2>
            <p className="sub" style={{ margin: 0, textAlign: "center" }}>{c.name} hasn&apos;t added anything to buy or support. New pages usually fill up within a few days.</p>
          </div>
        ) : (
          [
          ...orders.map((o): Placed => {
            const left = Math.max(0, Math.ceil((Date.parse(o.deadline) - Date.now()) / 86_400_000));
            if (o.kind === "goal" && o.targetAmount) {
              const held = BigInt(o.heldAmount);
              const goal = BigInt(o.targetAmount);
              return { id: o.blockId, node: (
                <Link key={o.id} href={`/${c.handle}/order/${o.id}`} className="order-card press" data-testid="goal-card" data-block-id={o.blockId}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span className="pill" style={{ background: "var(--fuji-light)" }}>Goal <span lang="ja">目標</span></span>
                    <span className="sub">{isFull(o) ? "Reached!" : `${left} day${left === 1 ? "" : "s"} left`}</span>
                  </div>
                  <h2>{o.title}</h2>
                  <AmountBar held={held} target={goal} />
                  <div className="kv" style={{ fontSize: 13.5 }}><strong>{formatCkb(held)} of {formatAmount(goal, o.assetId)}{orderCreatorPrice(ownMoney.get(o.blockId) ?? null, "targetAmount")
                    ? <span className="local-price" data-testid="goal-own-money"> · {c.name}&apos;s goal <CreatorMoney price={orderCreatorPrice(ownMoney.get(o.blockId) ?? null, "targetAmount")} /></span>
                    : <LocalPrice shannons={goal} asset={o.assetId} />}</strong><span className="sub">{o.joined} supporter{o.joined === 1 ? "" : "s"}</span></div>
                  {isFull(o) ? <>
                    <span className="cta done" data-testid="goal-reached">Reached · thank you!</span>
                    <span className="sub" style={{ textAlign: "center" }}>{c.name} is confirming it; it takes no more supporters.</span>
                  </> : <>
                    <span className="cta">Hold a share from {formatAmount(BigInt(o.unitPrice), o.assetId)}</span>
                    <span className="sub" style={{ textAlign: "center" }}>Held, not sent, until it&apos;s reached. If not, it comes straight back to you.</span>
                  </>}
                </Link>
              ) };
            }
            return { id: o.blockId, node: (
              <Link key={o.id} href={`/${c.handle}/order/${o.id}`} className="order-card press" data-testid="order-card" data-block-id={o.blockId}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span className="pill" style={{ background: "var(--yuzu-light)" }}>Group order <span lang="ja">みんなで</span></span>
                  <span className="sub">{isFull(o) ? "Full!" : `${left} day${left === 1 ? "" : "s"} left`}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <h2>{o.title}</h2>
                  <PriceTag shannons={o.unitPrice} asset={o.assetId} size={17} local={orderCreatorPrice(ownMoney.get(o.blockId) ?? null, "unitPrice")} fixedLine="fixed when it opened" />
                </div>
                <Thread joined={o.joined} target={o.target} />
                <div className="kv" style={{ fontSize: 13.5 }}><strong>{o.joined} of {o.target} joined</strong><span className="sub">{isFull(o) ? "It's happening" : `${Math.max(0, o.target - o.joined)} more and it happens`}</span></div>
                {isFull(o) ? <>
                  <span className="cta done" data-testid="order-full-card">Full · no places left</span>
                  <span className="sub" style={{ textAlign: "center" }}>{c.name} is confirming it now.</span>
                </> : <>
                  <span className="cta">Join for {formatAmount(BigInt(o.unitPrice), o.assetId)}</span>
                  <span className="sub" style={{ textAlign: "center" }}>Held, not sent, until it fills. If not, it comes straight back to you.</span>
                </>}
              </Link>
            ) };
          }),
          ...stories.map((b): Placed => ({ id: b.id, node: (
            <Link key={b.id} href={`/${c.handle}/listen?b=${b.id}`} className="block-row press" data-testid="story-block" data-block-id={b.id}>
              <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={BLOCK_ICON.metered} /></span>
              <span className="grow">{b.title}<span className="sub" style={{ display: "block", fontSize: 12 }}>{b.config.chapters.length} chapters{b.config.firstFree ? " · first one free" : ""} · stop any time</span></span>
              <PriceTag shannons={b.config.pricePerChapter} asset={b.asset} suffix="/ch" local={creatorPriceOf(b.local, "pricePerChapter")} />
            </Link>
          ) })),
          ...clubs.map((b): Placed => ({ id: b.id, node: (
            <Link key={b.id} href={`/${c.handle}/club?b=${b.id}`} className="block-row press" data-testid="club-block" data-block-id={b.id}>
              <span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={BLOCK_ICON.membership} /></span>
              <span className="grow">{b.title}<span className="sub" style={{ display: "block", fontSize: 12 }}>{b.config.perks[0]}</span></span>
              <PriceTag shannons={b.config.price} asset={b.asset} suffix="/mo" local={creatorPriceOf(b.local, "price")} />
            </Link>
          ) })),
          ...shop.map((b): Placed => ({ id: b.id, node: (
            <Link key={b.id} href={`/${c.handle}/shop?b=${b.id}`} className="block-row press" data-testid="shop-block" data-block-id={b.id}>
              {b.config.photo
                ? <img className="tile photo" src={`/api/images/${b.config.photo}`} alt="" width={40} height={40} />
                : <span className="tile" style={{ background: "var(--yuzu-light)" }}><Svg svg={BLOCK_ICON.shop_item} /></span>}
              <span className="grow">{b.title}{b.config.description && <span className="sub" style={{ display: "block", fontSize: 12 }}>{b.config.description}</span>}</span>
              {b.config.variants.length > 0
                ? <PriceTag shannons={shopFromPrice(b.config)} asset={b.asset} prefix={shopPricesVary(b.config) ? "from " : ""} local={creatorLowestPriceOf(b.local, "variants[].price")} />
                : <PriceTag shannons={b.config.price} asset={b.asset} local={creatorPriceOf(b.local, "price")} />}
            </Link>
          ) })),
          ...unlocks.map((b): Placed => ({ id: b.id, node: (
            <Link key={b.id} href={`/${c.handle}/unlock?b=${b.id}`} className="block-row press" data-testid="unlock-block" data-block-id={b.id}>
              {b.config.cover
                ? <img className="tile photo" src={`/api/images/${b.config.cover}`} alt="" width={40} height={40} />
                : <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={BLOCK_ICON.unlock} /></span>}
              <span className="grow">{b.title}<span className="sub" style={{ display: "block", fontSize: 12 }}>{b.config.kind === "video" ? "Video" : b.config.kind === "audio" ? "Audio" : b.config.kind === "image" ? "Photo" : "File"} · opens the moment it&apos;s paid</span></span>
              <PriceTag shannons={b.config.price} asset={b.asset} local={creatorPriceOf(b.local, "price")} />
            </Link>
          ) })),
          ...askBlocks.map((b): Placed => ({ id: b.id, node: (
            <Link key={b.id} href={`/${c.handle}/ask?b=${b.id}`} className="block-row press" data-testid="ask-block" data-block-id={b.id}>
              <span className="tile" style={{ background: "var(--fuji-light)" }}><Svg svg={BLOCK_ICON.ask} /></span>
              <span className="grow">{b.title}<span className="sub" style={{ display: "block", fontSize: 12 }}>{b.config.kind === "booking"
                ? "Book a time · paid once it happens"
                : `${b.config.kind === "commission" ? "Delivered" : "Answered"} in ${b.config.daysToAnswer} day${b.config.daysToAnswer === 1 ? "" : "s"}, or you aren't charged`}</span></span>
              <PriceTag shannons={b.config.price} asset={b.asset} local={creatorPriceOf(b.local, "price")} />
            </Link>
          ) })),
          ...blocks.map((b): Placed => {
            const from = b.config.amounts[0];
            return { id: b.id, node: (
              <Link key={b.id} href={`/${c.handle}/treat?b=${b.id}`} className="block-row press" data-block-id={b.id}>
                <span className="tile" style={{ background: "var(--sakura-light)" }}><Svg svg={BLOCK_ICON.tip} /></span>
                <span className="grow">{b.title}</span>
                {from !== undefined ? <PriceTag shannons={from} asset={b.asset} prefix="from " local={creatorPriceOf(b.local, "amounts")} /> : <span className="display" style={{ fontSize: 14 }}>any amount</span>}
              </Link>
            ) };
          }),
          // A plain link (ADR-222): opens her other page in a new tab, with its site named, never a payment.
          ...links.map((b): Placed => ({ id: b.id, node: (
            <a key={b.id} href={b.config.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="block-row press" data-testid="link-block" data-block-id={b.id}>
              <span className="tile" style={{ background: "var(--washi-deep)" }}><Svg svg={LINK_ICON[b.config.icon ?? "link"]} /></span>
              <span className="grow">{b.title}<span className="sub" style={{ display: "block", fontSize: 12 }}>{linkHost(b.config.url)}</span></span>
              <span aria-hidden="true" className="display" style={{ fontSize: 18 }}>↗</span><span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) })),
          ].sort((x, y) => (rank.get(x.id) ?? 0) - (rank.get(y.id) ?? 0)).map((x) => x.node)
        )}
      </main>
      <aside className="page-wall" aria-label="Thank-you wall">
        <div className="wall-teaser">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2 className="wall-teaser-title">Thank-you wall</h2>
            {wall.total > 0 && <Link href={`/${c.handle}/wall`} className="see-all">See all {wall.total}</Link>}
          </div>
          {wall.latest ? (
            <p className="wall-one" data-testid="wall-latest"><strong>{wall.latest.from}</strong>: &ldquo;{wall.latest.body}&rdquo;</p>
          ) : (
            <p style={{ color: "var(--sub)" }}>No notes yet. Supporters&apos; notes will hang here on the red thread.</p>
          )}
          {deskNotes.length > 0 && (
            <ul className="wall-desk" data-testid="wall-desk">
              {deskNotes.map((n) => (
                <li key={n.id}>
                  <strong>{n.from}</strong>
                  <span>&ldquo;{n.body}&rdquo;</span>
                  <time dateTime={n.at.toISOString()}>{ago(n.at)}</time>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
      <footer className="page-foot">
        <Link href="/start">Get your own Tsunagu link</Link>
      </footer>
    </div>
  );
}
