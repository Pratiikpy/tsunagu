import "server-only";
import { formatAmount, shopFromPrice, shopPricesVary } from "@tsunagu/core";
import { listAskBlocks, listBlocks } from "./blocks";
import { listMembershipBlocks } from "./memberships";
import { listMeteredBlocks } from "./metered";
import { listUnlockBlocks } from "./unlocks";
import { shopBlock, unitsLeft, unitsTaken } from "./shop";
import { variantsLeft } from "./shop-quote";

/**
 * One live block as a card outside the page: an embed on the creator's own website (ADR-193) or a
 * link preview (ADR-197). Only what the public page already shows.
 */
export interface BlockCard {
  kind: "shop" | "treat" | "unlock" | "listen" | "club" | "ask";
  /** The block's id, for its page link. */
  id: string;
  title: string;
  /** Kind of thing, in a word or two: "Tip jar", "Unlock", "Club". */
  label: string;
  /** Its price line: "5 CKB", "from 1 CKB", "2 CKB a month", "1 CKB a chapter". */
  price: string;
  /** One more plain line: stock left, what members get, how long an answer takes. */
  detail: string | null;
  /** The button's words. */
  action: string;
}

/** A live block of this creator's as a card, or null when it isn't hers, isn't live, or isn't a payable kind. */
export async function blockCard(creatorId: string, blockId: string): Promise<BlockCard | null> {
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return null;
  const shop = await shopBlock(blockId);
  if (shop && shop.userId === creatorId) {
    if (shop.status !== "live") return null;
    // With choices, what is left is the sum of each choice's stock; any unlimited choice means no limit.
    const perChoice = shop.config.variants.length > 0 ? Object.values(await variantsLeft(shop)) : null;
    const left = perChoice
      ? (perChoice.some((n) => n === null) ? null : perChoice.reduce<number>((a, n) => a + (n ?? 0), 0))
      : unitsLeft(shop.config, await unitsTaken(shop.id));
    const from = shopPricesVary(shop.config) ? "from " : "";
    return { kind: "shop", id: shop.id, title: shop.title, label: "Shop item", price: `${from}${formatAmount(shopFromPrice(shop.config), shop.asset)}`,
      detail: left === null ? null : left === 0 ? "Sold out" : `${left} left`, action: left === 0 ? "See item" : "Buy on Tsunagu" };
  }
  const tip = (await listBlocks(creatorId, { liveOnly: true })).find((b) => b.id === blockId);
  if (tip) {
    const least = tip.config.amounts.length ? tip.config.amounts.reduce((a, b) => (b < a ? b : a)) : null;
    return { kind: "treat", id: tip.id, title: tip.title || "Send a treat", label: "Tip jar", price: least !== null && !tip.config.anyAmount ? `from ${formatAmount(least, tip.asset)}` : "Any amount",
      detail: tip.config.messages ? "With a note, if you like" : null, action: "Send a treat" };
  }
  const unlock = (await listUnlockBlocks(creatorId, { liveOnly: true })).find((b) => b.id === blockId);
  if (unlock) return { kind: "unlock", id: unlock.id, title: unlock.title, label: "Unlock", price: formatAmount(unlock.config.price, unlock.asset), detail: "Opens the moment you pay", action: "Unlock on Tsunagu" };
  const story = (await listMeteredBlocks(creatorId, { liveOnly: true })).find((b) => b.id === blockId);
  if (story) {
    const n = story.config.chapters.length;
    return { kind: "listen", id: story.id, title: story.title, label: story.config.kind === "video" ? "Episodes" : "Chapters", price: `${formatAmount(story.config.pricePerChapter, story.asset)} a chapter`,
      detail: `${n} chapter${n === 1 ? "" : "s"}${story.config.firstFree ? ", the first one free" : ""}`, action: story.config.kind === "video" ? "Start watching" : "Start listening" };
  }
  const club = (await listMembershipBlocks(creatorId, { liveOnly: true })).find((b) => b.id === blockId);
  if (club) return { kind: "club", id: club.id, title: club.title, label: "Club", price: `${formatAmount(club.config.price, club.asset)} a month`, detail: club.config.perks[0] ?? null, action: "Join the club" };
  const ask = (await listAskBlocks(creatorId, { liveOnly: true })).find((b) => b.id === blockId);
  if (ask) {
    const word = ask.config.kind === "booking" ? "Booking" : ask.config.kind === "commission" ? "Commission" : "Question";
    return { kind: "ask", id: ask.id, title: ask.title, label: word, price: formatAmount(ask.config.price, ask.asset),
      detail: `Held until delivered, back to you if not within ${ask.config.daysToAnswer} days`, action: ask.config.kind === "booking" ? "Book on Tsunagu" : "Ask on Tsunagu" };
  }
  return null;
}
