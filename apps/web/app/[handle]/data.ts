import "server-only";
import { and, asc, count, desc, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";
import { messages, paymentRequests, receipts, tipPrivacy, users } from "@tsunagu/db";
import { assetOf, avatarOf, supporterTotal, sumByAsset, themeOf, usdPerCkbOf, type Avatar, type AssetId, type AssetTotals, type SupporterPayment, type Theme } from "@tsunagu/core";
import { currentRates } from "@/lib/rates";
import { db } from "@/lib/server";

export interface Creator { id: string; handle: string; name: string; bio: string; theme: Theme; avatar: Avatar }
export interface WallNote { from: string; body: string }

/** A creator by public handle, or null. The handle is validated before it reaches the database. */
export async function findCreator(handle: string): Promise<Creator | null> {
  if (!/^[a-z0-9_]{3,30}$/.test(handle)) return null;
  const [u] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName, bio: users.bio, theme: users.theme, avatar: users.avatar })
    .from(users).where(eq(users.handle, handle));
  if (!u?.handle) return null;
  return { id: u.id, handle: u.handle, name: u.displayName || u.handle, bio: u.bio, theme: themeOf(u.theme), avatar: avatarOf(u.avatar) };
}

/**
 * The name a public note is shown under: "Someone" when the fan sent it without their name (the
 * receipt still keeps their label for them and the creator's records), or when there is no label.
 */
function shownName(label: string | null, anonymous: boolean | null): string {
  return anonymous ? "Someone" : label ?? "Someone";
}

/** The newest public note from a paid payment, and how many public notes there are. */
export async function wallTeaser(creatorId: string): Promise<{ latest: WallNote | null; total: number }> {
  const paidPublic = and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true), isNull(messages.hiddenAt));
  const [latest] = await db.select({ body: messages.body, from: receipts.payerLabel, anonymous: tipPrivacy.anonymous })
    .from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(tipPrivacy, eq(tipPrivacy.paymentRequestId, paymentRequests.id))
    .where(paidPublic).orderBy(desc(paymentRequests.updatedAt)).limit(1);
  const [n] = await db.select({ n: count() }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id)).where(paidPublic);
  return { latest: latest ? { from: shownName(latest.from, latest.anonymous), body: latest.body } : null, total: n?.n ?? 0 };
}

export interface WallEntry { id: string; from: string; body: string; purpose: string; paid: bigint; asset: AssetId; at: Date; payerId: string | null; reply: string | null }
export const WALL_PAGE = 30;

/** Public notes on paid payments to a creator, newest first, one page at a time. */
export async function wallPage(creatorId: string, before: Date | null): Promise<WallEntry[]> {
  const rows = await db.select({
    id: messages.id, body: messages.body, reply: messages.reply, purpose: paymentRequests.purpose, from: receipts.payerLabel, payerId: paymentRequests.payerUserId,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt, anonymous: tipPrivacy.anonymous,
  }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(tipPrivacy, eq(tipPrivacy.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true), isNull(messages.hiddenAt),
      before ? lt(paymentRequests.updatedAt, before) : undefined))
    .orderBy(desc(paymentRequests.updatedAt)).limit(WALL_PAGE);
  return rows.map((r) => ({ id: r.id, from: shownName(r.from, r.anonymous), body: r.body, purpose: r.purpose, paid: r.amount + r.fee, asset: assetOf(r.asset), at: r.at, payerId: r.anonymous ? null : r.payerId, reply: r.reply }));
}

/** Public notes on payments that became paid after `after`, oldest first (for the stream overlay). */
export async function wallSince(creatorId: string, after: Date, limit = 10): Promise<WallEntry[]> {
  const rows = await db.select({
    id: messages.id, body: messages.body, reply: messages.reply, purpose: paymentRequests.purpose, from: receipts.payerLabel, payerId: paymentRequests.payerUserId,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paymentRequests.updatedAt, anonymous: tipPrivacy.anonymous,
  }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(tipPrivacy, eq(tipPrivacy.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true), isNull(messages.hiddenAt), gt(paymentRequests.updatedAt, after)))
    .orderBy(asc(paymentRequests.updatedAt)).limit(limit);
  return rows.map((r) => ({ id: r.id, from: shownName(r.from, r.anonymous), body: r.body, purpose: r.purpose, paid: r.amount + r.fee, asset: assetOf(r.asset), at: r.at, payerId: r.anonymous ? null : r.payerId, reply: r.reply }));
}

export interface Supporter {
  payerId: string;
  name: string;
  /** What they paid, per asset: shown as "120 CKB · 4.5 RUSD". Never summed across assets. */
  totals: AssetTotals;
  /** Their total in CKB for their level: CKB as is, RUSD at the rate stored with each payment. */
  total: bigint;
  notes: number;
  /** RUSD payments left out of `total` because no rate (stored or current) was available. */
  uncounted: number;
}

/**
 * Each supporter's public total to this creator: paid payments that carry a public note, so a
 * level never reveals private payments. Biggest first, by CKB equivalent.
 *
 * Levels have thresholds in CKB. RUSD counts by its CKB equivalent at the rate stored with its own
 * payment (`quote.perCkb.usd`); a RUSD payment with no stored quote counts at the current rate, and
 * if there is none either it is left out of the level (counted in `uncounted`), never guessed.
 */
export async function publicSupporters(creatorId: string): Promise<Supporter[]> {
  const rows = await db.select({
    payerId: paymentRequests.payerUserId,
    name: receipts.payerLabel,
    assetId: paymentRequests.assetId,
    amount: paymentRequests.assetAmount,
    fee: paymentRequests.platformFee,
    quote: paymentRequests.quote,
  }).from(messages)
    .innerJoin(paymentRequests, eq(messages.paymentRequestId, paymentRequests.id))
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(tipPrivacy, eq(tipPrivacy.paymentRequestId, paymentRequests.id))
    // A tip sent without a name never shows on a public level (ADR-195).
    .where(and(eq(paymentRequests.payeeUserId, creatorId), eq(paymentRequests.status, "paid"), eq(messages.public, true), isNull(messages.hiddenAt), isNotNull(paymentRequests.payerUserId), isNull(tipPrivacy.paymentRequestId)));
  const byPayer = new Map<string, { name: string | null; notes: number; payments: SupporterPayment[] }>();
  for (const r of rows) {
    const key = r.payerId as string;
    const entry = byPayer.get(key) ?? { name: null, notes: 0, payments: [] };
    const asset = assetOf(r.assetId);
    const gross = r.amount + r.fee;
    if (r.name && (entry.name === null || r.name > entry.name)) entry.name = r.name; // one label per supporter: the greatest, as the SQL max() it replaces
    entry.notes++;
    entry.payments.push({ asset, amount: gross, usdPerCkb: usdPerCkbOf(r.quote) });
    byPayer.set(key, entry);
  }
  // The current rate is fetched only when a RUSD payment has no stored quote to count at.
  const needsCurrent = [...byPayer.values()].some((e) => e.payments.some((p) => p.asset === "rusd" && p.usdPerCkb === null));
  const current = needsCurrent ? usdPerCkbOf(await currentRates().catch(() => null)) : null;
  return [...byPayer.entries()].map(([payerId, e]) => {
    const { total, uncounted } = supporterTotal(e.payments, current);
    return { payerId, name: e.name ?? "Someone", totals: sumByAsset(e.payments.map((p) => ({ assetId: p.asset, amount: p.amount }))), total, notes: e.notes, uncounted };
  }).sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0));
}
