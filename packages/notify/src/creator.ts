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
  readonly kind: "pocket.pool_low";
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
