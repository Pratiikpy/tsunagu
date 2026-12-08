import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { paymentRequests, users } from "@tsunagu/db";
import { assetOf, monthStartIn, supporterLevel, supporterTotal, sumByAsset, usdPerCkbOf, type AssetTotals, type SupporterLevel, type SupporterPayment } from "@tsunagu/core";
import { publicSupporters } from "@/app/[handle]/data";
import { listMembershipBlocks, memberCount } from "./memberships";
import { currentRates } from "./rates";
import { db } from "./server";
import { savedZoneOf } from "./time-zone";

/**
 * What counts as support: what fans pay a creator for. Shares of a split (her own payments to
 * collaborators), settle-up between friends, invoices to clients and app requests are not support.
 */
export const SUPPORT_PURPOSES = ["tip", "shop_item", "unlock", "membership", "group_order", "goal", "ask", "metered"] as const;

export interface CreatorSupporter {
  payerId: string;
  name: string;
  /** Everything they paid this creator, per asset (what they paid, fee included). Never added across assets. */
  totals: AssetTotals;
  /** All of it in CKB, for ranking: CKB as is, RUSD at each payment's stored rate. */
  rank: bigint;
  /** The level the public wall shows them at: from their payments with a public note only. */
  wallLevel: SupporterLevel | null;
  payments: number;
  firstAt: Date;
}

export interface SupportersSummary {
  supporters: CreatorSupporter[];
  /** People whose first payment to this creator was this month. */
  newThisMonth: CreatorSupporter[];
  /** Members of the creator's clubs with perks right now. */
  members: number;
}

/**
 * A creator's supporters (C_Supporters): everyone signed in who paid her for something, biggest
 * first. The wall level stays the wall's own (public notes only, as `publicSupporters` computes it),
 * so the creator sees each person at the level everyone else sees; private payments never raise a
 * public level. RUSD counts at the rate stored with its payment; with none stored, at today's rate;
 * with no rate at all it is left out of the ranking, never guessed.
 */
export async function creatorSupporters(creatorId: string, now = new Date()): Promise<SupportersSummary> {
  const [rows, onWall] = await Promise.all([
    db.select({
      payerId: paymentRequests.payerUserId, handle: users.handle, displayName: users.displayName,
      assetId: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, quote: paymentRequests.quote,
      at: paymentRequests.updatedAt,
    }).from(paymentRequests)
      .leftJoin(users, eq(paymentRequests.payerUserId, users.id))
      .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), isNotNull(paymentRequests.payerUserId), inArray(paymentRequests.purpose, [...SUPPORT_PURPOSES]))),
    publicSupporters(creatorId),
  ]);
  // The wall's own levels, computed exactly as the wall computes them.
  const wallLevel = new Map(onWall.map((s) => [s.payerId, supporterLevel(s.total)]));
  const byPayer = new Map<string, { name: string; all: SupporterPayment[]; firstAt: Date }>();
  for (const r of rows) {
    const key = r.payerId as string;
    const entry = byPayer.get(key) ?? { name: r.displayName || r.handle || "Someone", all: [], firstAt: r.at };
    entry.all.push({ asset: assetOf(r.assetId), amount: r.amount + r.fee, usdPerCkb: usdPerCkbOf(r.quote) });
    if (r.at < entry.firstAt) entry.firstAt = r.at;
    byPayer.set(key, entry);
  }
  const needsCurrent = [...byPayer.values()].some((e) => e.all.some((p) => p.asset === "rusd" && p.usdPerCkb === null));
  const current = needsCurrent ? usdPerCkbOf(await currentRates().catch(() => null)) : null;
  const supporters = [...byPayer.entries()].map(([payerId, e]): CreatorSupporter => ({
    payerId, name: e.name,
    totals: sumByAsset(e.all.map((p) => ({ assetId: p.asset, amount: p.amount }))),
    rank: supporterTotal(e.all, current).total,
    wallLevel: wallLevel.get(payerId) ?? null,
    payments: e.all.length, firstAt: e.firstAt,
  })).sort((a, b) => (b.rank > a.rank ? 1 : b.rank < a.rank ? -1 : a.name.localeCompare(b.name)));
  // "This month" is her month, in the zone she saved (QA area F, finding 4).
  const zone = await savedZoneOf(creatorId);
  const monthStart = monthStartIn(now, zone);
  const newThisMonth = supporters.filter((s) => s.firstAt >= monthStart).sort((a, b) => b.firstAt.getTime() - a.firstAt.getTime());
  const clubs = await listMembershipBlocks(creatorId, { liveOnly: false });
  const members = (await Promise.all(clubs.map((c) => memberCount(c.id)))).reduce((s, n) => s + n, 0);
  return { supporters, newThisMonth, members };
}
