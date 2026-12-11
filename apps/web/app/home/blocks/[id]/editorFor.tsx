import "server-only";
import type { ReactNode } from "react";
import { API_SCOPES, formatTotals } from "@tsunagu/core";
import { assetLockReason, listAskBlocks, listBlocks } from "@/lib/blocks";
import { and, eq } from "drizzle-orm";
import { mediaAssets } from "@tsunagu/db";
import { db, pocketSettings, rp } from "@/lib/server";
import { listUnlockBlocks } from "@/lib/unlocks";
import { listShopBlocks, unitsTaken } from "@/lib/shop";
import { variantUnitsTaken } from "@/lib/shop-quote";
import { listMembershipBlocks, memberCount } from "@/lib/memberships";
import { listMeteredBlocks } from "@/lib/metered";
import { apiCounts, apiMonth, apiPayload, listApiBlocks } from "@/lib/api-access";
import { storedBlockVersion } from "@/lib/block-version";
import { AskEditor } from "./AskEditor";
import { UnlockEditor } from "./UnlockEditor";
import { ShopEditor } from "./ShopEditor";
import { ClubEditor } from "./ClubEditor";
import { MeteredEditor } from "./MeteredEditor";
import { ApiEditor } from "./ApiEditor";
import { blockShortRef } from "@/lib/short-ref";
import { TipEditor } from "./TipEditor";
import { LinkEditor } from "./LinkEditor";
import { BlockedAskers } from "./BlockedAskers";
import { blockedAskers } from "@/lib/request-safety";
import { listLinkBlocks } from "@/lib/links";
import { BlockShareProvider, type BlockShareLinks } from "./BlockShare";
import { ClubManage } from "./ClubManage";
import { memberList, postsFor } from "@/lib/club-posts";

interface Owner { id: string; handle: string | null; displayName: string }

/**
 * The editor for one of the creator's blocks, filled from what is stored, or null when it isn't
 * hers or isn't an editable block. Used by the block's own page and by the desktop builder.
 */
export async function editorFor(user: Owner, id: string): Promise<ReactNode | null> {
  // What the editor opens on: its save is refused if the block changes elsewhere meanwhile.
  const version = await storedBlockVersion(user.id, id);
  if (!version) return null;
  const api = (await listApiBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (api) {
    const month = await apiMonth(api.id);
    // What apps could read now in each scope, so the editor can say before saving that there is nothing yet.
    const readable = apiCounts(await apiPayload(user.id, user.handle ?? "", { ...api.config, scopes: [...API_SCOPES] }));
    return <ApiEditor version={version} assetLocked={await assetLockReason(api.id, api.asset)} local={api.local ?? null} asset={api.asset} rusdAvailable={Boolean(pocketSettings.rusd)} id={api.id} status={api.status} title={api.title} price={api.config.pricePerRequest.toString()} scopes={[...api.config.scopes]} description={api.config.description}
      address={`${rp.origin}/api/x/${user.handle}`} month={{ calls: month.calls, earned: formatTotals(month.totals) }} readable={readable} />;
  }
  const story = (await listMeteredBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (story) {
    const first = story.config.chapters[0]?.assetId;
    const [wrap] = first ? await db.select({ creatorWrap: mediaAssets.creatorWrap }).from(mediaAssets).where(and(eq(mediaAssets.id, first), eq(mediaAssets.userId, user.id))) : [];
    return withShare(await shareLinks(user, story, "listen"), <MeteredEditor version={version} firstChapterWrap={wrap?.creatorWrap ?? null} assetLocked={await assetLockReason(story.id, story.asset)} local={story.local ?? null} asset={story.asset} rusdAvailable={Boolean(pocketSettings.rusd)} id={story.id} status={story.status} title={story.title} config={{ ...story.config, pricePerChapter: story.config.pricePerChapter.toString() }} settings={pocketSettings} rpId={rp.id} />);
  }
  const club = (await listMembershipBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (club) {
    const tools = <ClubManage blockId={club.id} posts={await postsFor(club.id, { read: true, as: "creator", until: null }, 50)} members={await memberList(club.id)} />;
    return withShare(await shareLinks(user, club, "club"), <ClubEditor version={version} assetLocked={await assetLockReason(club.id, club.asset)} local={club.local ?? null} asset={club.asset} rusdAvailable={Boolean(pocketSettings.rusd)} id={club.id} status={club.status} title={club.title} price={club.config.price.toString()} perks={[...club.config.perks]} description={club.config.description} members={await memberCount(club.id)} />, tools);
  }
  const shop = (await listShopBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (shop) {
    const c = shop.config;
    return <ShopEditor version={version} assetLocked={await assetLockReason(shop.id, shop.asset)} local={shop.local ?? null} asset={shop.asset} rusdAvailable={Boolean(pocketSettings.rusd)} id={shop.id} status={shop.status} title={shop.title} taken={await unitsTaken(shop.id)}
      takenByVariant={Object.fromEntries(await Promise.all(c.variants.map(async (v) => [v.id, await variantUnitsTaken(shop.id, v.id)] as const)))}
      payUrl={`${rp.origin}/${user.handle}/shop?b=${await blockShortRef(user.id, shop.id)}`} embedUrl={`${rp.origin}/embed/${user.handle}/${shop.id}`}
      config={{ price: c.price.toString(), stock: c.stock, description: c.description, maxPerOrder: c.maxPerOrder, photo: c.photo, delivery: c.delivery.map((d) => ({ ...d, fee: d.fee.toString() })),
        variants: c.variants.map((v) => ({ id: v.id, label: v.label, price: v.price.toString(), stock: v.stock })) }} />;
  }
  const unlock = (await listUnlockBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (unlock) {
    return withShare(await shareLinks(user, unlock, "unlock"), <UnlockEditor version={version} assetLocked={await assetLockReason(unlock.id, unlock.asset)} local={unlock.local ?? null} asset={unlock.asset} rusdAvailable={Boolean(pocketSettings.rusd)} id={unlock.id} status={unlock.status} title={unlock.title} config={{ ...unlock.config, price: unlock.config.price.toString() }} settings={pocketSettings} rpId={rp.id} />);
  }
  const ask = (await listAskBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (ask) {
    return withShare(await shareLinks(user, ask, "ask"), <AskEditor version={version} assetLocked={await assetLockReason(ask.id, ask.asset)} local={ask.local ?? null} asset={ask.asset} rusdAvailable={Boolean(pocketSettings.rusd)} id={ask.id} status={ask.status} name={user.displayName || user.handle || "me"} initial={{
      title: ask.title, price: ask.config.price.toString(), daysToAnswer: ask.config.daysToAnswer, maxOpen: ask.config.maxOpen, creatorPledgeKey: ask.config.creatorPledgeKey,
      // Times that have passed drop off, so saving never trips over them.
      kind: ask.config.kind, sessionMinutes: ask.config.sessionMinutes, slots: ask.config.slots.filter((s) => Date.parse(s) > Date.now()),
    }} />, <BlockedAskers initial={await blockedAskers(user.id)} />);
  }
  const link = (await listLinkBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (link) return <LinkEditor version={version} id={link.id} status={link.status} title={link.title} url={link.config.url} icon={link.config.icon} />;
  const block = (await listBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (!block) return null;
  return withShare(await shareLinks(user, block, "treat"), (
    <TipEditor version={version} assetLocked={await assetLockReason(block.id, block.asset)} local={block.local ?? null} id={block.id} status={block.status}
      asset={block.asset} rusdAvailable={Boolean(pocketSettings.rusd)} initial={{
      title: block.title, amounts: block.config.amounts.map(String), anyAmount: block.config.anyAmount,
      messages: block.config.messages, thankYou: block.config.thankYou,
    }} />
  ));
}

/** Where each kind of block is paid for, and what its share card says (ADR-193). */
const SHARE_COPY = {
  treat: { heading: "Get treats anywhere", hint: "Put it in your bio, on stream or on a sign: scanning opens your tip jar, ready to send." },
  unlock: { heading: "Sell it anywhere", hint: "Post the link or show the code: scanning opens this unlock, ready to pay." },
  listen: { heading: "Share your story", hint: "Scanning opens the story at its first chapter; readers pay chapter by chapter." },
  club: { heading: "Invite members", hint: "Scanning opens your club, ready to join for a month." },
  ask: { heading: "Take requests anywhere", hint: "Scanning opens your request form. Money is held until you deliver." },
} as const;

/** A live block's pay link (with its short reference, ADR-119), embed address and card text; null otherwise. */
async function shareLinks(user: Owner, block: { id: string; title: string; status: string }, page: keyof typeof SHARE_COPY): Promise<BlockShareLinks | null> {
  if (block.status !== "live" || !user.handle) return null;
  return {
    url: `${rp.origin}/${user.handle}/${page}?b=${await blockShortRef(user.id, block.id)}`,
    embedUrl: `${rp.origin}/embed/${user.handle}/${block.id}`,
    title: block.title || "My page", ...SHARE_COPY[page],
  };
}

function withShare(links: BlockShareLinks | null, editor: ReactNode, extra: ReactNode = null): ReactNode {
  return <BlockShareProvider links={links} extra={extra}>{editor}</BlockShareProvider>;
}
