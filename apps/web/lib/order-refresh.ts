import "server-only";
import { releaseDeadJoins } from "@/lib/campaigns";
import { payments } from "@/lib/server";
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

export async function refreshOrderForView(campaignId: string): Promise<void> {
  await refreshes.run(campaignId, async () => {
    // A join cut off before its payment left the fan's pocket is given up first, so it reads as failed.
    if (/^[0-9a-f-]{36}$/.test(campaignId)) await releaseDeadJoins({ campaignId }).catch(() => undefined);
    await payments.reconcileCampaign(campaignId).catch(() => null);
    return undefined;
  });
}
