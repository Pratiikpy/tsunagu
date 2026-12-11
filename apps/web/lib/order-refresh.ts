import "server-only";
import { releaseDeadJoins } from "@/lib/campaigns";
import { and, eq, inArray } from "drizzle-orm";
import { campaignParticipants, campaigns } from "@tsunagu/db";
import { db, log, payments } from "@/lib/server";
import { createCoalescer } from "@/lib/coalesce";

/**
 * Bring a group order up to date with the hub before its page renders, without letting page views
 * drive the shared hub (audit 11, P2-1). Reconciling an order makes up to four hub calls per
 * participant, each with a 20 s timeout, and the page is public: a reload loop used to become a
 * stream of hub calls, and a hanging hub hung the page.
 *
 * - One refresh per order at a time: views that arrive while one runs share it.
 * - At most one per order every ORDER_REFRESH_COOLDOWN_MS: views inside that window use the
 *   database as it stands (the worker reconciles every order each minute anyway).
 * - A view waits at most ORDER_REFRESH_WAIT_MS; a slower refresh finishes in the background and
 *   the page shows the last known state, which the order's own polling then picks up.
 */
export const ORDER_REFRESH_COOLDOWN_MS = 5_000;
export const ORDER_REFRESH_WAIT_MS = 3_000;

const refreshes = createCoalescer<undefined>({ cooldownMs: ORDER_REFRESH_COOLDOWN_MS, waitMs: ORDER_REFRESH_WAIT_MS });
/** For an order with money on the move: still one refresh at a time, but no pause between them. */
const liveRefreshes = createCoalescer<undefined>({ cooldownMs: 0, waitMs: ORDER_REFRESH_WAIT_MS });

/** Order states in which money is being charged or released, so the hub's truth changes by the second. */
const MOVING_STATES = ["filled", "settling", "closing"] as const;

/**
 * Is money on the move for this order right now: someone's join hasn't been read as held yet, or the
 * order is charging or releasing? Then a view must not be shown a state up to five seconds old: a
 * page loaded just after the third person joined read "2 of 3" (found by the features retest).
 * One cheap indexed read; the cooldown still protects idle orders, which is where reload loops hit.
 */
async function moneyOnTheMove(campaignId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(campaignId)) return false;
  const [joining] = await db.select({ id: campaignParticipants.id }).from(campaignParticipants)
    .where(and(eq(campaignParticipants.campaignId, campaignId), eq(campaignParticipants.status, "joining"))).limit(1);
  if (joining) return true;
  const [moving] = await db.select({ id: campaigns.id }).from(campaigns)
    .where(and(eq(campaigns.id, campaignId), inArray(campaigns.status, [...MOVING_STATES]))).limit(1);
  return Boolean(moving);
}

export async function refreshOrderForView(campaignId: string): Promise<void> {
  const coalescer = (await moneyOnTheMove(campaignId).catch(() => false)) ? liveRefreshes : refreshes;
  await coalescer.run(campaignId, async () => {
    // A join cut off before its payment left the fan's pocket is given up first, so it reads as failed.
    if (/^[0-9a-f-]{36}$/.test(campaignId)) await releaseDeadJoins({ campaignId }).catch(log.failed("dead_joins_release_failed", { campaignId }));
    await payments.reconcileCampaign(campaignId).catch(() => null);
    return undefined;
  });
}
