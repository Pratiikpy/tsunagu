import { and, eq, ne } from "drizzle-orm";
import { linkConfigFromJson, linkConfigToJson, safeLinkUrl, validateLinkConfig, localPricingFromJson, apiAccessConfigFromJson, apiAccessConfigToJson, validateApiAccessConfig, meteredConfigFromJson, meteredConfigToJson, validateMeteredConfig, membershipConfigFromJson, membershipConfigToJson, validateMembershipConfig, shopConfigFromJson, shopConfigToJson, validateShopConfig, askConfigFromJson, askConfigToJson, tipConfigFromJson, tipConfigToJson, unlockConfigFromJson, unlockConfigToJson, validateAskConfig, validateBlockTitle, validateTipConfig, validateUnlockConfig, imageIdOf } from "@tsunagu/core";
import { blocks, images } from "@tsunagu/db";
import { apiPayload, apiServesNothing } from "@/lib/api-access";
import { assetLockReason } from "@/lib/blocks";
import { BLOCK_CHANGED, blockVersion } from "@/lib/block-version";
import { db, jsonError, pocketSettings, requireUser } from "@/lib/server";

/**
 * Block types whose payment routes pass the block's asset on (createInstantCharge's `asset`, or the
 * hold invoice's token for questions). Group orders and goals choose theirs when published.
 */
const RUSD_BLOCK_TYPES = ["tip", "shop_item", "unlock", "membership", "metered", "api_access", "ask"] as const;

type Params = { params: Promise<{ id: string }> };

/** A picture may only be put on a block by the creator who uploaded it. */
async function ownImage(userId: string, imageId: string | null): Promise<boolean> {
  if (imageId === null) return true;
  const [row] = await db.select({ id: images.id }).from(images).where(and(eq(images.id, imageId), eq(images.userId, userId)));
  return Boolean(row);
}

async function ownBlock(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [b] = await db.select().from(blocks).where(and(eq(blocks.id, id), eq(blocks.userId, userId), ne(blocks.status, "archived")));
  return b ?? null;
}

/** Change a block's title, settings or visibility. Every field is checked before saving. */
export async function PATCH(request: Request, { params }: Params) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await ownBlock(user.id, (await params).id);
  if (!block) return jsonError(404, "No such block");
  const body = (await request.json().catch(() => null)) as { title?: unknown; config?: unknown; status?: unknown; asset?: unknown; version?: unknown } | null;
  if (!body) return jsonError(400, "Malformed request");
  // An editor sends the version it opened; a newer save from elsewhere refuses this one rather
  // than being quietly undone by it. (Showing or hiding alone sends none: it changes nothing typed.)
  if (body.version !== undefined && body.version !== blockVersion(block)) return Response.json({ error: BLOCK_CHANGED, code: "changed" }, { status: 409 });
  const patch: Partial<typeof blocks.$inferInsert> = {};
  // Limits are stated in what the block is priced in: the asset being set, else its own.
  const sym = (body.asset === "rusd" || (body.asset === undefined && block.currency === "rusd")) ? "RUSD" : "CKB";
  if (body.title !== undefined) {
    if (typeof body.title !== "string") return jsonError(400, "Title must be text");
    const check = validateBlockTitle(body.title);
    if (!check.ok) return jsonError(400, check.reason);
    patch.title = body.title.trim();
  }
  if (body.config !== undefined) {
    if (block.type === "link") {
      // A plain link (ADR-222): the address is put in its normal form here, so what is stored is what was checked.
      const sent = linkConfigFromJson(body.config);
      const priced = (body.config as { local?: unknown }).local;
      if (!sent || (priced !== undefined && priced !== null)) return jsonError(400, "Those settings could not be read");
      const safe = safeLinkUrl(sent.url);
      if ("refusal" in safe) return jsonError(400, safe.refusal);
      const config = { url: safe.url, icon: sent.icon };
      const check = validateLinkConfig(config);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = linkConfigToJson(config);
    } else if (block.type === "api_access") {
      const config = apiAccessConfigFromJson(body.config);
      if (!config) return jsonError(400, "Those settings could not be read");
      const check = validateApiAccessConfig(config, sym);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = apiAccessConfigToJson(config);
    } else if (block.type === "metered") {
      // Chapters are added by uploading them; the editor changes the price, the free first chapter
      // and the description. Making chapter 1 free once it exists publishes its key, which only the
      // creator's device can open (`freeKey`, from her own sealed copy); making it paid again
      // withdraws the key, and her pocket then seals chapter 1 for buyers like any other chapter.
      const current = meteredConfigFromJson(block.config);
      const sent = body.config as { pricePerChapter?: unknown; firstFree?: unknown; description?: unknown; freeKey?: unknown };
      if (!current || typeof sent.pricePerChapter !== "string" || !/^\d{1,30}$/.test(sent.pricePerChapter) || typeof sent.description !== "string" || typeof sent.firstFree !== "boolean") return jsonError(400, "Those settings could not be read");
      let freeKey = current.freeKey;
      if (current.chapters.length > 0 && sent.firstFree !== current.firstFree) {
        if (sent.firstFree) {
          if (typeof sent.freeKey !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(sent.freeKey)) return jsonError(400, "Open this on your own device to make chapter 1 free");
          freeKey = sent.freeKey;
        } else {
          freeKey = null;
        }
      }
      const config = { ...current, pricePerChapter: BigInt(sent.pricePerChapter), firstFree: sent.firstFree, freeKey: sent.firstFree ? freeKey : null, description: sent.description.trim() };
      const check = validateMeteredConfig(config, { requireChapters: body.status === "live" || block.status === "live" }, sym);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = meteredConfigToJson(config);
    } else if (block.type === "membership") {
      const config = membershipConfigFromJson(body.config);
      if (!config) return jsonError(400, "Those settings could not be read");
      const check = validateMembershipConfig({ ...config, perks: config.perks.map((p) => p.trim()).filter(Boolean) }, sym);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = membershipConfigToJson({ ...config, perks: config.perks.map((p) => p.trim()).filter(Boolean) });
    } else if (block.type === "shop_item") {
      const config = shopConfigFromJson(body.config);
      if (!config) return jsonError(400, "Those settings could not be read");
      const check = validateShopConfig(config, sym);
      if (!check.ok) return jsonError(400, check.reason);
      if (!(await ownImage(user.id, config.photo))) return jsonError(400, "Upload the photo again");
      patch.config = shopConfigToJson(config);
    } else if (block.type === "unlock") {
      // The file itself is set only by uploading it; the editor changes the price and description.
      const current = unlockConfigFromJson(block.config);
      const sent = body.config as { price?: unknown; description?: unknown; cover?: unknown };
      if (!current || typeof sent.price !== "string" || !/^\d{1,30}$/.test(sent.price) || typeof sent.description !== "string") return jsonError(400, "Those settings could not be read");
      // Cover: left out keeps the current one; null removes it; an id sets one this creator uploaded.
      const cover = sent.cover === undefined ? current.cover : sent.cover === null ? null : imageIdOf(sent.cover);
      if (sent.cover !== undefined && sent.cover !== null && cover === null) return jsonError(400, "Those settings could not be read");
      if (!(await ownImage(user.id, cover))) return jsonError(400, "Upload the cover again");
      const config = { ...current, price: BigInt(sent.price), description: sent.description.trim(), cover };
      const check = validateUnlockConfig(config, { requireFile: body.status === "live" || block.status === "live" }, sym);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = unlockConfigToJson(config);
    } else if (block.type === "ask") {
      const config = askConfigFromJson(body.config);
      if (!config) return jsonError(400, "Those settings could not be read");
      const check = validateAskConfig(config, undefined, sym);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = askConfigToJson(config);
    } else {
      const config = tipConfigFromJson(body.config);
      if (!config) return jsonError(400, "Those settings could not be read");
      const check = validateTipConfig(config, sym);
      if (!check.ok) return jsonError(400, check.reason);
      patch.config = tipConfigToJson(config);
    }
  }
  // Prices set in the creator's own currency travel with the config (ADR-9 amended): validated,
  // and only for fields this block type has; `local: null` switches the block back to CKB.
  if (patch.config && body.config !== undefined) {
    const raw = (body.config as { local?: unknown } | null)?.local;
    if (raw !== undefined && raw !== null) {
      const local = localPricingFromJson(raw);
      if (!local) return jsonError(400, "That currency or price isn't supported");
      const known = local.fields;
      const target = patch.config as Record<string, unknown>;
      for (const field of Object.keys(known)) {
        const top = field.replace(/\[\]\..*$/, "");
        if (!(top in target)) return jsonError(400, `This block has no ${top} to price`);
      }
      patch.config = { ...target, local: { currency: local.currency, fields: known } };
    }
  }
  if (body.asset !== undefined) {
    if (body.asset !== "ckb" && body.asset !== "rusd") return jsonError(400, "Unknown asset");
    if (body.asset === "rusd" && (!pocketSettings.rusd || !(RUSD_BLOCK_TYPES as readonly string[]).includes(block.type))) return jsonError(400, "This can't take RUSD yet");
    // A block that has taken money keeps its asset: its payments, members and receipts are in it.
    const current = block.currency === "rusd" ? "rusd" : "ckb";
    if (body.asset !== current) {
      const locked = await assetLockReason(block.id, block.currency);
      if (locked) return jsonError(409, locked);
    }
    patch.currency = body.asset;
  }
  if (body.status !== undefined) {
    if (body.status !== "live" && body.status !== "hidden" && body.status !== "draft") return jsonError(400, "Unknown status");
    // An unlock goes on the page only once it has its file.
    if (body.status === "live" && block.type === "metered" && (meteredConfigFromJson(patch.config ?? block.config)?.chapters.length ?? 0) < 2) return jsonError(400, "Add at least two chapters");
    if (body.status === "live" && block.type === "unlock" && !unlockConfigFromJson(patch.config ?? block.config)?.assetId) return jsonError(400, "Choose the file fans unlock");
    // Apps pay for what they read: access with nothing to read would sell an empty answer (QA area E, finding 4).
    if (body.status === "live" && block.type === "api_access") {
      const config = apiAccessConfigFromJson(patch.config ?? block.config);
      if (config && apiServesNothing(await apiPayload(user.id, user.handle ?? "", config))) {
        return jsonError(400, "There's nothing for apps to read yet. Put a shop item, an unlock or a group order on your page first, or choose what they can read to match.");
      }
    }
    patch.status = body.status;
  }
  if (Object.keys(patch).length === 0) return jsonError(400, "Nothing to change");
  await db.update(blocks).set(patch).where(eq(blocks.id, block.id));
  // The version this save leaves, so an editor that stays open carries on from it.
  return Response.json({ ok: true, version: blockVersion({ title: patch.title ?? block.title, config: patch.config ?? block.config, currency: patch.currency ?? block.currency }) });
}

/** Remove a block from the page. Its past payments and receipts are kept. */
export async function DELETE(_request: Request, { params }: Params) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const block = await ownBlock(user.id, (await params).id);
  if (!block) return jsonError(404, "No such block");
  await db.update(blocks).set({ status: "archived" }).where(eq(blocks.id, block.id));
  return Response.json({ ok: true });
}
