import "server-only";
import type { Metadata } from "next";
import { blockCard, type BlockCard } from "./block-card";
import { campaignView } from "./campaigns";
import { ogImagePath, previewMetadata } from "./preview";
import { resolveBlockRef, resolveCampaignRef } from "./short-ref";
import { findCreator } from "../app/[handle]/data";

const NOT_FOUND: Metadata = { title: "Not found", robots: { index: false } };

/** A creator's page preview: her name, her bio, her picture card (ADR-197). */
export async function creatorMetadata(handle: string): Promise<Metadata> {
  const c = await findCreator(handle);
  if (!c) return NOT_FOUND;
  // The words are the site's own (its name; the template adds " · Tsunagu"); the plumbing is ADR-197.
  return previewMetadata({ title: c.name, description: c.bio || `Support ${c.name} on Tsunagu.`,
    path: `/${c.handle}`, image: ogImagePath("creator", { h: c.handle }), type: "profile" });
}

const VERB: Record<BlockCard["kind"], string> = { shop: "Buy", treat: "Send a treat to", unlock: "Unlock", listen: "Listen to", club: "Join", ask: "Ask" };

/**
 * One block's page preview (shop item, tip jar, unlock, chapters, club, request), named by its
 * link's `?b=` reference. Without one, the page shows the creator's first block of that kind,
 * and the preview is the creator's own.
 */
export async function blockMetadata(handle: string, ref: string | undefined, page: BlockCard["kind"]): Promise<Metadata> {
  const c = await findCreator(handle);
  if (!c) return NOT_FOUND;
  const id = await resolveBlockRef(c.id, ref);
  if (id === null) return NOT_FOUND;
  const card = id ? await blockCard(c.id, id) : null;
  if (!card || card.kind !== page) return creatorMetadata(handle);
  const title = page === "treat" ? `Send ${c.name} a treat` : page === "ask" ? `${card.title} · ${c.name}` : `${card.title} from ${c.name}`;
  return previewMetadata({
    title, description: `${VERB[page]} on Tsunagu: ${card.price}${card.detail ? `. ${card.detail}` : ""}.`,
    path: `/${c.handle}/${page}?b=${ref}`, image: ogImagePath("block", { h: c.handle, b: ref }),
  });
}

/** A group order or goal's preview: what it is, how full, when it closes. */
export async function orderMetadata(handle: string, ref: string): Promise<Metadata> {
  const c = await findCreator(handle);
  const id = c ? await resolveCampaignRef(c.id, ref) : null;
  const v = id ? await campaignView(id) : null;
  if (!c || !v || v.kind === "ask") return NOT_FOUND;
  const goal = v.kind === "goal";
  const closes = new Date(v.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const progress = goal ? "" : `${v.joined} of ${v.target} joined. `;
  return previewMetadata({
    title: goal ? `${v.title}: ${v.creatorName}'s goal` : `Join ${v.creatorName}'s group order: ${v.title}`,
    description: `${progress}Closes ${closes}. Your money is held, not sent, until it ${goal ? "reaches its goal" : "fills"}; otherwise it's yours again.`,
    path: `/${c.handle}/order/${ref}`, image: ogImagePath("order", { h: c.handle, o: ref }),
  });
}
