import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, countDistinct, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { assetOf, SUPPORT_PURPOSES, sumByAsset, weekStartIn, addWeeksIn, weeklyRetention, type AssetTotals, type PaymentFact, type WeekActivity } from "@tsunagu/core";
import { blocks, onboardingEvents, paymentRequests, pockets, users } from "@tsunagu/db";
import { db } from "./server";

/**
 * When a payer committed the money: the hub's first read of it as held or paid (`held_at`), else
 * the row's last change. A group-order join paid in week 1 and confirmed in week 3 is week 1's act.
 */
const paidAt = sql<Date>`coalesce(${paymentRequests.heldAt}, ${paymentRequests.updatedAt})`.mapWith((v: string | Date) => new Date(v));

/** The supporters' paid payments to one creator, as `supporterRetention` in @tsunagu/core reads them. */
export async function supportPaymentsTo(userId: string): Promise<PaymentFact[]> {
  const rows = await db.select({ payerId: paymentRequests.payerUserId, purpose: paymentRequests.purpose, status: paymentRequests.status, at: paidAt })
    .from(paymentRequests)
    .where(and(eq(paymentRequests.payeeUserId, userId), eq(paymentRequests.status, "paid"), inArray(paymentRequests.purpose, [...SUPPORT_PURPOSES])));
  return rows.map((r) => ({ ...r, payeeId: userId }));
}

/** The operator's allow-list: user ids in OPERATOR_USER_IDS (comma or space separated). */
export function operatorIds(): ReadonlySet<string> {
  const raw = process.env.OPERATOR_USER_IDS ?? "";
  return new Set(raw.split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)));
}

export function isOperator(userId: string | null | undefined): boolean {
  return !!userId && operatorIds().has(userId.toLowerCase());
}

export interface OperatorWeek { readonly week: string; readonly fans: WeekActivity; readonly creators: WeekActivity; readonly volume: AssetTotals }

export interface OperatorView {
  readonly weeks: readonly OperatorWeek[];
  /** All time, real accounts only. */
  readonly payingFans: number;
  readonly paidCreators: number;
  readonly volume: AssetTotals;
  readonly payments: number;
  readonly funnel: { readonly signedUp: number; readonly addedBlock: number; readonly openedPocket: number; readonly received: number; readonly sent: number };
  /** The guided start (PLAN 10.2), real accounts only: how many reached each step, and how many hit a problem at it. */
  readonly guide: GuideCounts;
  readonly excluded: { readonly accounts: Record<"suite" | "handle" | "operator", number>; readonly payments: number };
}

export interface GuideCounts {
  readonly started: number;
  readonly wallet: number;
  readonly money: number;
  readonly pocket: number;
  readonly problems: { readonly wallet: number; readonly money: number; readonly pocket: number };
}

const WEEKS = 8;

/**
 * Tsunagu-wide numbers for the operator (PLAN 10.3). Only payments between two real accounts count:
 * a payment from or to a test account is left out, and counted as left out. Weeks are cut in UTC.
 */
export async function operatorView(now: Date): Promise<OperatorView> {
  const payer = alias(users, "payer");
  const payee = alias(users, "payee");
  const support = and(eq(paymentRequests.status, "paid"), inArray(paymentRequests.purpose, [...SUPPORT_PURPOSES]), ne(paymentRequests.payerUserId, paymentRequests.payeeUserId));
  const real = and(isNull(payer.testAccount), isNull(payee.testAccount));
  const from = addWeeksIn(weekStartIn(now, "UTC"), -WEEKS, "UTC");

  const [recent, totals, perAsset, excludedPayments, testAccounts, funnel, guide] = await Promise.all([
    db.select({ payerId: paymentRequests.payerUserId, payeeId: paymentRequests.payeeUserId, asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, at: paidAt })
      .from(paymentRequests).innerJoin(payer, eq(payer.id, paymentRequests.payerUserId)).innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
      .where(and(support, real, gte(sql`coalesce(${paymentRequests.heldAt}, ${paymentRequests.updatedAt})`, from))),
    db.select({ fans: countDistinct(paymentRequests.payerUserId), creators: countDistinct(paymentRequests.payeeUserId), n: sql<number>`count(*)::int` })
      .from(paymentRequests).innerJoin(payer, eq(payer.id, paymentRequests.payerUserId)).innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
      .where(and(support, real)),
    db.select({ asset: paymentRequests.assetId, total: sql<string>`sum(${paymentRequests.assetAmount} + ${paymentRequests.platformFee})::text` })
      .from(paymentRequests).innerJoin(payer, eq(payer.id, paymentRequests.payerUserId)).innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
      .where(and(support, real)).groupBy(paymentRequests.assetId),
    db.select({ n: sql<number>`count(*)::int` })
      .from(paymentRequests).innerJoin(payer, eq(payer.id, paymentRequests.payerUserId)).innerJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
      .where(and(support, or(sql`${payer.testAccount} IS NOT NULL`, sql`${payee.testAccount} IS NOT NULL`))),
    db.select({ reason: users.testAccount, n: sql<number>`count(*)::int` }).from(users).where(sql`${users.testAccount} IS NOT NULL`).groupBy(users.testAccount),
    funnelCounts(),
    guideCounts(),
  ]);

  const fans = weeklyRetention(recent.map((r) => ({ personId: r.payerId as string, at: r.at })), { zone: "UTC", now, weeks: WEEKS });
  const creators = weeklyRetention(recent.map((r) => ({ personId: r.payeeId, at: r.at })), { zone: "UTC", now, weeks: WEEKS });
  const weeks = fans.map((f, i) => {
    const start = new Date(`${f.week}T00:00:00Z`).getTime();
    const end = addWeeksIn(new Date(start), 1, "UTC").getTime();
    const inWeek = recent.filter((r) => r.at.getTime() >= start && r.at.getTime() < end);
    return { week: f.week, fans: f, creators: creators[i] as WeekActivity, volume: sumByAsset(inWeek.map((r) => ({ assetId: r.asset, amount: r.amount + r.fee }))) };
  });
  const accounts = { suite: 0, handle: 0, operator: 0 };
  for (const t of testAccounts) if (t.reason === "suite" || t.reason === "handle" || t.reason === "operator") accounts[t.reason] = t.n;
  return {
    weeks,
    payingFans: totals[0]?.fans ?? 0,
    paidCreators: totals[0]?.creators ?? 0,
    payments: totals[0]?.n ?? 0,
    volume: sumByAsset(perAsset.map((r) => ({ assetId: assetOf(r.asset), amount: BigInt(r.total) }))),
    funnel,
    guide,
    excluded: { accounts, payments: excludedPayments[0]?.n ?? 0 },
  };
}

/**
 * How far real accounts got: signed up, added a block to their page, opened a pocket, and were paid
 * or paid someone (any paid payment with another real account; an app's call has no payer and counts
 * for the creator it paid). The guided start's own steps are `guideCounts`.
 */
async function funnelCounts(): Promise<OperatorView["funnel"]> {
  const [row] = await db.execute<{ signed_up: number; added_block: number; opened_pocket: number; received: number; sent: number }>(sql`
    WITH real_users AS (SELECT id FROM ${users} WHERE test_account IS NULL),
    paid AS (
      SELECT pr.payer_user_id, pr.payee_user_id FROM ${paymentRequests} pr
      LEFT JOIN ${users} a ON a.id = pr.payer_user_id
      JOIN ${users} b ON b.id = pr.payee_user_id
      WHERE pr.status = 'paid' AND a.test_account IS NULL AND b.test_account IS NULL
        AND pr.payer_user_id IS DISTINCT FROM pr.payee_user_id
    )
    SELECT
      (SELECT count(*)::int FROM real_users) AS signed_up,
      (SELECT count(*)::int FROM real_users r WHERE EXISTS (SELECT 1 FROM ${blocks} bl WHERE bl.user_id = r.id)) AS added_block,
      (SELECT count(*)::int FROM real_users r WHERE EXISTS (SELECT 1 FROM ${pockets} p WHERE p.user_id = r.id)) AS opened_pocket,
      (SELECT count(DISTINCT payee_user_id)::int FROM paid) AS received,
      (SELECT count(DISTINCT payer_user_id)::int FROM paid WHERE payer_user_id IS NOT NULL) AS sent
  `).then((r) => r.rows);
  return { signedUp: row?.signed_up ?? 0, addedBlock: row?.added_block ?? 0, openedPocket: row?.opened_pocket ?? 0, received: row?.received ?? 0, sent: row?.sent ?? 0 };
}

/**
 * The guided start's drop-off (PLAN 10.2), from `onboarding_events`, real accounts only. Each step
 * counts the people who finished it: made a wallet, had enough CKB, and opened their pocket with
 * the guide open (an open pocket the guide saw, so a pocket opened elsewhere and never shown to the
 * guide is not counted here; "Opened a pocket" in the main funnel counts every pocket). Problems are
 * the people who hit at least one failure at that step: a wallet that didn't connect or wasn't for
 * this network; the faucet or the balance read failing; a pocket that didn't open.
 */
async function guideCounts(): Promise<GuideCounts> {
  const [row] = await db.execute<{ started: number; wallet: number; money: number; pocket: number; p_wallet: number; p_money: number; p_pocket: number }>(sql`
    WITH ev AS (
      SELECT e.user_id, e.step, e.outcome FROM ${onboardingEvents} e JOIN ${users} u ON u.id = e.user_id WHERE u.test_account IS NULL
    )
    SELECT
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step = 'started') AS started,
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step = 'wallet' AND outcome = 'done') AS wallet,
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step = 'money' AND outcome = 'done') AS money,
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step = 'pocket' AND outcome = 'done') AS pocket,
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step = 'wallet' AND outcome = 'failed') AS p_wallet,
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step IN ('faucet', 'balance', 'money') AND outcome = 'failed') AS p_money,
      (SELECT count(DISTINCT user_id)::int FROM ev WHERE step = 'pocket' AND outcome = 'failed') AS p_pocket
  `).then((r) => r.rows);
  return {
    started: row?.started ?? 0, wallet: row?.wallet ?? 0, money: row?.money ?? 0, pocket: row?.pocket ?? 0,
    problems: { wallet: row?.p_wallet ?? 0, money: row?.p_money ?? 0, pocket: row?.p_pocket ?? 0 },
  };
}
