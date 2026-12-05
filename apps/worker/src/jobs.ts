import { sweepExpired } from "@tsunagu/auth";
import type { schema } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import type { Payments } from "@tsunagu/payments";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Job } from "./schedule.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The CKB tip should move at least this often; older means the chain or our node is stuck. */
export const MAX_TIP_AGE_MS = 10 * MINUTE;

/** The jobs that today's features need (LLD §7). Campaign, ask and membership jobs arrive with them. */
export function buildJobs(deps: { db: NodePgDatabase<typeof schema>; gateway: Gateway; payments: Payments; idleEvictMs: number }): Job[] {
  const { db, gateway, payments } = deps;
  return [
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
  ];
}
