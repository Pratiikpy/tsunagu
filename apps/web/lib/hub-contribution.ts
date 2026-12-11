import "server-only";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { DEFAULT_HUB_CONTRIBUTIONS_PER_DAY, HUB_CONTRIBUTION_WINDOW_MS, hubContributionAllowed } from "@tsunagu/core";
import { hubContributions, pockets } from "@tsunagu/db";
import { db, pocketSettings } from "./server";

/** What the hub can put into a pocket's channel: plain CKB, or a pocket token. */
export type ContributionAsset = "ckb" | "rusd" | "wbtc";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** How many pocket channels the hub funds per day across everyone (HUB_CONTRIBUTIONS_PER_DAY; ADR-121). */
function contributionsPerDay(): number {
  const raw = process.env.HUB_CONTRIBUTIONS_PER_DAY?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) : DEFAULT_HUB_CONTRIBUTIONS_PER_DAY;
}

/**
 * Whether the hub may put its own funds into one more of this account's channels in `asset`
 * (audit 06, M3; ADR-121): at most HUB_CONTRIBUTIONS_PER_ACCOUNT per asset in a month, and the day's
 * total under its cap. Counted under one lock for every account, inside the caller's transaction, so
 * a burst of new accounts can't all pass the daily count. Every path where the hub accepts a pocket's
 * opening with its own funds asks this first and records what it put in with recordContribution.
 */
export async function contributionAllowed(tx: Tx, userId: string, asset: ContributionAsset): Promise<boolean> {
  // The local dev chain's hub is a throwaway funded by its own fixture, and its test suites open
  // hundreds of pockets a day: the caps guard real networks only.
  if (pocketSettings.devChain) return true;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('hub-contribution'))`);
  const now = Date.now();
  const [mine] = await tx.select({ n: count() }).from(hubContributions)
    .where(and(eq(hubContributions.userId, userId), eq(hubContributions.token, asset), gt(hubContributions.createdAt, new Date(now - HUB_CONTRIBUTION_WINDOW_MS))));
  const [day] = await tx.select({ n: count() }).from(hubContributions).where(gt(hubContributions.createdAt, new Date(now - 86_400_000)));
  return hubContributionAllowed({ accountRecent: mine?.n ?? 0, lastDay: day?.n ?? 0, perDay: contributionsPerDay() });
}

/** Record what the hub put into one channel (nothing when it put in nothing). */
export async function recordContribution(tx: Tx, c: { userId: string; role: "main" | "helper"; asset: ContributionAsset; temporaryChannelId: string; amount: bigint }): Promise<void> {
  if (c.amount <= 0n) return;
  const [p] = await tx.select({ id: pockets.id }).from(pockets).where(and(eq(pockets.userId, c.userId), eq(pockets.role, c.role), eq(pockets.status, "active")));
  await tx.insert(hubContributions).values({ userId: c.userId, pocketId: p?.id ?? null, token: c.asset, temporaryChannelId: c.temporaryChannelId, amount: c.amount }).onConflictDoNothing();
}

/**
 * Decide and reserve the hub's contribution to one opening in a short transaction of its own, so the
 * lock every contribution shares is never held while the hub is called (audit 06 follow-up, N11).
 * Returns what may be put in (0 when a cap is reached); the reservation is the recorded row, which
 * settleContribution corrects if the hub ends up putting in less.
 */
export async function reserveContribution(c: { userId: string; role: "main" | "helper"; asset: ContributionAsset; temporaryChannelId: string; wanted: bigint }): Promise<bigint> {
  if (c.wanted <= 0n) return 0n;
  return db.transaction(async (tx) => {
    const given = (await contributionAllowed(tx, c.userId, c.asset)) ? c.wanted : 0n;
    await recordContribution(tx, { userId: c.userId, role: c.role, asset: c.asset, temporaryChannelId: c.temporaryChannelId, amount: given });
    return given;
  });
}

/** What the hub really put into an opening reserved with reserveContribution: nothing removes the reservation. */
export async function settleContribution(temporaryChannelId: string, reserved: bigint, put: bigint): Promise<void> {
  if (put === reserved) return;
  if (put <= 0n) await db.delete(hubContributions).where(eq(hubContributions.temporaryChannelId, temporaryChannelId));
  else await db.update(hubContributions).set({ amount: put }).where(eq(hubContributions.temporaryChannelId, temporaryChannelId));
}
