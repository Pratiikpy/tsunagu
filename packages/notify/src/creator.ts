import { formatAmount } from "@tsunagu/core";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { schema } from "@tsunagu/db";

type Db = NodePgDatabase<typeof schema>;

/**
 * Below this many unused payment slots (pooled payment hashes, of the 40 an open pocket keeps) an away
 * creator is told to open Tsunagu (LLD §7 `pool.low`). Each sale while she is away uses one, and with
 * none left a fan is told she "needs to open Tsunagu before this can be bought".
 */
export const POOL_LOW_AT = 10;
/** A pocket unseen for this long counts as away here: a creator who just switched apps isn't pinged. */
const AWAY_FOR_MS = 30 * 60_000;

/** Blocks that sell through the creator's own payment slots (holds use the fan's own secret instead). */
const SLOT_SELLING_TYPES = ["tip", "shop_item", "unlock", "metered", "membership", "invoice", "api_access"] as const;

export interface CreatorDue {
  readonly userId: string;
  readonly kind: "pocket.pool_low" | "order.release" | "order.returning";
  readonly subject: string;
  readonly message: { readonly title: string; readonly body: string; readonly url: string; readonly tag: string };
}

/**
 * Away creators with something on sale whose pocket is close to running out of payment slots, once
 * per creator per (UTC) day. A creator whose always-on helper is connected is left alone: sales then
 * go to the helper and its own slots.
 */
export async function poolLowDue(db: Db, now: Date): Promise<CreatorDue[]> {
  const awaySince = new Date(now.getTime() - AWAY_FOR_MS);
  const types = sql.join(SLOT_SELLING_TYPES.map((t) => sql`${t}`), sql`, `);
  const rows = await db.execute<{ user_id: string; slots: number }>(sql`
    select p.user_id, (select count(*)::int from hash_pool h
        where h.user_id = p.user_id and h.pocket_id is null and h.used_by_request_id is null and h.hash_algorithm = 'ckb_hash') as slots
    from pockets p
    where p.role = 'main' and p.status = 'active' and p.token_ciphertext is not null
      and (p.last_seen_at is null or p.last_seen_at < ${awaySince})
      and exists (select 1 from blocks b where b.user_id = p.user_id and b.status = 'live' and b.type in (${types}))
      and not exists (select 1 from pockets hp where hp.user_id = p.user_id and hp.role = 'helper' and hp.status = 'active'
        and hp.token_ciphertext is not null and hp.last_seen_at >= ${awaySince})`);
  const day = now.toISOString().slice(0, 10);
  return rows.rows.filter((r) => r.slots < POOL_LOW_AT).map((r) => ({
    userId: r.user_id, kind: "pocket.pool_low" as const, subject: `${r.user_id}:${day}`,
    message: {
      title: "Open Tsunagu so fans can keep paying you",
      body: r.slots === 0
        ? "Your pocket has used all its payment slots while you were away; new payments wait until you open it."
        : `Your pocket has ${r.slots} payment ${r.slots === 1 ? "slot" : "slots"} left; it makes more each time you open it.`,
      url: "/pocket", tag: "pool-low",
    },
  }));
}

/** A moment as people read it in a push: "12 Dec, 19:34 UTC". */
export const whenUtc = (d: Date) => `${d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).replace(",", "")} UTC`;

/**
 * Money held in an order that closed without going ahead, still waiting for the creator's pocket to
 * give it back (ADR-202). Only her pocket can sign that, so she is told once a day while she is away,
 * and each fan is told once what is happening and the latest date it is released when its hold ends (read from
 * the hub's own record of the hold, `lock_expires_at`, by the worker's `hold.return-times`).
 */
export async function heldInClosedOrdersDue(db: Db, now: Date): Promise<CreatorDue[]> {
  const awaySince = new Date(now.getTime() - AWAY_FOR_MS);
  const rows = await db.execute<{ campaign_id: string; title: string; creator_id: string; creator_name: string | null; creator_handle: string | null; request_id: string;
    payer_id: string | null; amount: string; fee: string; asset: string; returns_at: string | Date | null; away: boolean }>(sql`
    select c.id as campaign_id, b.title, b.user_id as creator_id, u.display_name as creator_name, u.handle as creator_handle,
      pr.id as request_id, pr.payer_user_id as payer_id, pr.asset_amount::text as amount, pr.platform_fee::text as fee, pr.asset_id as asset,
      pr.lock_expires_at as returns_at,
      not exists (select 1 from pockets p where p.user_id = b.user_id and p.role = 'main' and p.status = 'active' and p.last_seen_at >= ${awaySince}) as away
    from campaigns c
      join blocks b on b.id = c.block_id
      join users u on u.id = b.user_id
      join campaign_participants cp on cp.campaign_id = c.id
      join payment_requests pr on pr.id = cp.payment_request_id
    where c.status = 'closing' and pr.kind = 'hold' and pr.status in ('held', 'waiting')`);
  const day = now.toISOString().slice(0, 10);
  const out: CreatorDue[] = [];
  const byOrder = new Map<string, typeof rows.rows>();
  // Raw rows carry timestamps as text (drizzle keeps them unparsed); read each as a Date once.
  for (const r of rows.rows) byOrder.set(r.campaign_id, [...(byOrder.get(r.campaign_id) ?? []), { ...r, returns_at: r.returns_at === null ? null : new Date(r.returns_at) }]);
  for (const [campaignId, holds] of byOrder) {
    const first = holds[0];
    if (!first) continue;
    const what = first.title.trim() || "Your order";
    const latest = holds.map((h) => h.returns_at).filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime())).sort((a, b) => b.getTime() - a.getTime())[0];
    if (first.away) {
      out.push({
        userId: first.creator_id, kind: "order.release", subject: `${campaignId}:release:${day}`,
        message: {
          title: `${what}: ${holds.length === 1 ? "1 person's money is" : `${holds.length} people's money is`} waiting to go back`,
          body: `The order closed without going ahead. Open Tsunagu and your pocket gives it back${latest ? `; otherwise it is released when the holds end, by ${whenUtc(latest)}` : ""}.`,
          url: `/home/orders/${campaignId}`, tag: `order-${campaignId}`,
        },
      });
    }
    const name = first.creator_name || first.creator_handle || "The creator";
    for (const h of holds) {
      if (!h.payer_id || !h.returns_at) continue;
      const amount = formatAmount(BigInt(h.amount) + BigInt(h.fee), h.asset === "rusd" ? "rusd" : h.asset === "wbtc" ? "wbtc" : "ckb");
      const at = h.returns_at as Date;
      out.push({
        userId: h.payer_id, kind: "order.returning", subject: `${h.request_id}:returning`,
        message: {
          title: `${what} didn't go ahead: your ${amount} is coming back`,
          body: `It goes back as soon as ${name} opens Tsunagu, or when its hold ends, by ${whenUtc(at)} at the latest; your pocket takes it in the next time you open Tsunagu. Nobody can take it.`,
          url: `/${first.creator_handle ?? ""}/order/${campaignId}`, tag: `order-${campaignId}`,
        },
      });
    }
  }
  return out;
}
