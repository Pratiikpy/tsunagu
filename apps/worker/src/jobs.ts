import { sweepExpired } from "@tsunagu/auth";
import type { schema } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import { runNotifications, type Sender } from "@tsunagu/notify";
import type { Payments } from "@tsunagu/payments";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Job } from "./schedule.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The CKB tip should move at least this often; older means the chain or our node is stuck. */
export const MAX_TIP_AGE_MS = 10 * MINUTE;

/**
 * The hub adds its own liquidity to each pocket it opens, and one opening reserves one coin for up
 * to five minutes. Below either floor new pockets start failing ("capacity not enough", seen on
 * testnet 5 Dec), so the operator is alerted first. Overridable with HUB_MIN_FUNDS_CKB / HUB_MIN_COINS.
 */
/** What the hub adds to each pocket (its auto-accept amount, ADR-23): 1,000 CKB by default. */
export const HUB_POCKET_CONTRIBUTION_SHANNONS = BigInt(process.env.HUB_POCKET_CONTRIBUTION_CKB ?? "1000") * 100_000_000n;
export const HUB_MIN_FUNDS_SHANNONS = BigInt(process.env.HUB_MIN_FUNDS_CKB ?? "10000") * 100_000_000n;
export const HUB_MIN_COINS = Number(process.env.HUB_MIN_COINS ?? "5");
/** A coin worth funding a pocket from: its contribution plus 10 CKB for fees and change. */
const USABLE_COIN_SHANNONS = HUB_POCKET_CONTRIBUTION_SHANNONS + 10n * 100_000_000n;

/** The hub's spendable funds and how many coins can fund an opening. */
export async function hubFunds(gateway: Gateway): Promise<{ total: bigint; coins: number }> {
  const { default_funding_lock_script: lock } = await gateway.hubNodeInfo();
  const search = { script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } };
  let total = 0n;
  let coins = 0;
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const res = (await gateway.ckb("get_cells", [search, "asc", "0x64", cursor])) as { objects: Array<{ output: { capacity: string } }>; last_cursor: string };
    for (const c of res.objects) {
      const capacity = BigInt(c.output.capacity);
      total += capacity;
      if (capacity >= USABLE_COIN_SHANNONS) coins++;
    }
    if (res.objects.length < 100) break;
    cursor = res.last_cursor;
  }
  return { total, coins };
}

/** The jobs that today's features need (LLD §7). Campaign, ask and membership jobs arrive with them. */
export function buildJobs(deps: { db: NodePgDatabase<typeof schema>; gateway: Gateway; payments: Payments; idleEvictMs: number; push: Sender | null; onPushError?: (error: unknown) => void }): Job[] {
  const { db, gateway, payments } = deps;
  return [
    // Web Push: a payment waiting, a request to deliver or delivered, a renewal open (only when set up).
    ...(deps.push ? [{ name: "notify.send", everyMs: MINUTE, run: async () => { await runNotifications(db, deps.push as Sender, new Date(), deps.onPushError); return undefined; } }] : []),
    { name: "request.reconcile", everyMs: 30 * SECOND, run: () => payments.reconcileOpen({ all: false }) },
    { name: "request.reconcile-all", everyMs: 60 * MINUTE, run: () => payments.reconcileOpen({ all: true }) },
    { name: "tenant.sweep", everyMs: MINUTE, run: () => payments.sweepIdleTenants(deps.idleEvictMs) },
    // Group orders: fill, deadline and settlement are all recomputed from hub reads (LLD §5.2).
    { name: "campaign.reconcile", everyMs: MINUTE, run: () => payments.reconcileCampaigns() },
    { name: "auth.sweep", everyMs: 60 * MINUTE, run: async () => { await sweepExpired(db); return undefined; } },
    {
      name: "hub.health", everyMs: MINUTE,
      run: async () => {
        await gateway.hubStatus();
        const header = (await gateway.ckb("get_tip_header", [])) as { timestamp: string };
        const age = Date.now() - Number(BigInt(header.timestamp));
        if (age > MAX_TIP_AGE_MS) throw new Error(`CKB tip is ${Math.round(age / MINUTE)} minutes old`);
        return undefined;
      },
    },
    {
      name: "hub.funds", everyMs: 5 * MINUTE,
      run: async () => {
        const { total, coins } = await hubFunds(gateway);
        if (total < HUB_MIN_FUNDS_SHANNONS || coins < HUB_MIN_COINS) {
          throw new Error(`hub is low on funds: ${total / 100_000_000n} CKB in ${coins} usable coins; top it up and split it (apps/web/scripts/hub-split-cells.mjs)`);
        }
        return undefined;
      },
    },
  ];
}
