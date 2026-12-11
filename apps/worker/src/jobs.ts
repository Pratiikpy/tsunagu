import { sweepExpired } from "@tsunagu/auth";
import type { schema } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import { dispatchNotifications, recordActivity, runNotifications, type Sender } from "@tsunagu/notify";
import type { CchOrderStatusReader, Payments } from "@tsunagu/payments";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Job } from "./schedule.js";
import { checkOrderRoom, recordHoldReturnTimes, sweepLightning, sweepMintingKeepsakes } from "./sweeps.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The CKB tip should move at least this often; older means the chain or our node is stuck. */
export const MAX_TIP_AGE_MS = 10 * MINUTE;

/**
 * The hub adds its own liquidity to each pocket it opens, and one opening reserves one coin for up
 * to five minutes. Below either floor new pockets start failing ("capacity not enough", seen on
 * testnet 5 Dec), so the operator is alerted first. Overridable with HUB_MIN_FUNDS_CKB / HUB_MIN_COINS.
 */
/**
 * What the hub adds to each pocket (its auto-accept amount, ADR-23): 1,000 CKB by default. Read
 * from HUB_POCKET_CONTRIBUTION_CKB, else from the hub's own setting HUB_AUTO_ACCEPT_SHANNONS, so a
 * deploy that changes the hub's amount doesn't leave the alert sized for the old one.
 */
export function hubPocketContribution(env: NodeJS.ProcessEnv = process.env): bigint {
  if (env.HUB_POCKET_CONTRIBUTION_CKB) return BigInt(env.HUB_POCKET_CONTRIBUTION_CKB) * 100_000_000n;
  if (env.HUB_AUTO_ACCEPT_SHANNONS && env.HUB_AUTO_ACCEPT_SHANNONS !== "0") return BigInt(env.HUB_AUTO_ACCEPT_SHANNONS);
  // Auto-accept off: the app accepts openings by role (ADR-156), at most a creator's maximum.
  return BigInt(/^\d+$/.test(env.HUB_POCKET_CREATOR_MAX_CKB ?? "") ? (env.HUB_POCKET_CREATOR_MAX_CKB as string) : "1000") * 100_000_000n;
}
export const HUB_POCKET_CONTRIBUTION_SHANNONS = hubPocketContribution();
export const HUB_MIN_FUNDS_SHANNONS = BigInt(process.env.HUB_MIN_FUNDS_CKB ?? "10000") * 100_000_000n;
export const HUB_MIN_COINS = Number(process.env.HUB_MIN_COINS ?? "5");
/** A coin worth funding a pocket from: its contribution plus 10 CKB for fees and change. */
const USABLE_COIN_SHANNONS = HUB_POCKET_CONTRIBUTION_SHANNONS + 10n * 100_000_000n;

/**
 * Pages of 100 cells read when totalling the hub's wallet: 10,000 cells. Stopping at 1,000 made a
 * well-split hub look low on funds and raised false alerts (audit 05, P3-8).
 */
const MAX_CELL_PAGES = 100;

/** The hub's spendable funds and how many coins can fund an opening. */
export async function hubFunds(gateway: Gateway): Promise<{ total: bigint; coins: number }> {
  const { default_funding_lock_script: lock } = await gateway.hubNodeInfo();
  const search = { script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } };
  let total = 0n;
  let coins = 0;
  let cursor: string | null = null;
  for (let page = 0; page < MAX_CELL_PAGES; page++) {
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

type Script = { code_hash: string; hash_type: string; args: string };

/** RUSD on the testnet (Fiber v0.11.0-rc2 config/testnet/config.yml), as the web app pins it. */
const TESTNET_RUSD: Script = { code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a", hash_type: "type", args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b" };

/** The token pockets hold beside CKB here: RUSD_TYPE_SCRIPT (dev chain), testnet RUSD, or none. */
export function rusdScript(env: NodeJS.ProcessEnv = process.env): Script | null {
  // As in the web app: the override names the dev chain's test token, so only the dev chain reads it.
  if (env.DEV_CHAIN === "true") return env.RUSD_TYPE_SCRIPT ? (JSON.parse(env.RUSD_TYPE_SCRIPT) as Script) : null;
  return env.CKB_NETWORK === "mainnet" ? null : TESTNET_RUSD;
}

/** wBTC for Lightning payments (PLAN 10.1): WBTC_TYPE_SCRIPT, as the web app reads it; never on mainnet. */
export function wbtcScript(env: NodeJS.ProcessEnv = process.env): Script | null {
  const raw = env.WBTC_TYPE_SCRIPT?.trim();
  return raw && env.CKB_NETWORK !== "mainnet" ? (JSON.parse(raw) as Script) : null;
}

/**
 * The hub puts HUB_POCKET_TOKEN_CONTRIBUTION of the token into each pocket's token channel (apps/web
 * lib/token-accept.ts). Below enough for HUB_MIN_TOKEN_POCKETS more openings, new token pockets
 * open send-only, so the operator is alerted first.
 */
export const HUB_MIN_TOKEN_POCKETS = BigInt(process.env.HUB_MIN_TOKEN_POCKETS ?? "10");

/** Token base units the hub's wallet holds (the first 16 data bytes of each xUDT cell). */
export async function hubTokens(gateway: Gateway, token: Script): Promise<bigint> {
  const { default_funding_lock_script: lock } = await gateway.hubNodeInfo();
  let total = 0n;
  let cursor: string | null = null;
  for (let page = 0; page < MAX_CELL_PAGES; page++) {
    const res = (await gateway.ckb("get_cells", [{ script: lock, script_type: "lock", filter: { script: token } }, "asc", "0x64", cursor])) as { objects: Array<{ output_data: string }>; last_cursor: string };
    for (const c of res.objects) {
      const hex = c.output_data.slice(2, 34);
      if (hex.length < 32) continue;
      let v = 0n;
      for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16));
      total += v;
    }
    if (res.objects.length < 100) break;
    cursor = res.last_cursor;
  }
  return total;
}

/** The jobs that today's features need (LLD §7). Campaign, ask and membership jobs arrive with them. */
export function buildJobs(deps: {
  db: NodePgDatabase<typeof schema>; gateway: Gateway; payments: Payments; idleEvictMs: number; push: Sender | null; onPushError?: (error: unknown) => void;
  /** The CCH order reader when Lightning is on (CCH_RPC_URL). */
  readCch?: CchOrderStatusReader | undefined;
  log?: (event: string, detail: Record<string, unknown>) => void;
}): Job[] {
  const { db, gateway, payments } = deps;
  const log = deps.log ?? (() => undefined);
  // The hub's own records of its tenants and its channels with them: operator reads that wake nobody.
  const hubPeers = {
    listTenants: async () => (await gateway.listTenants()) as { tenants: Array<{ tenant_id: string; invoice_pubkey?: string }> },
    peerChannels: (pubkey: string) => gateway.peerChannels(pubkey),
  };
  return [
    // Web Push: a payment waiting, a request to deliver or delivered, a renewal open (only when set up).
    // Logs what it did (sent, retrying, failed, muted) whenever it did anything (QA area F, E4).
    ...(deps.push ? [{ name: "notify.send", everyMs: MINUTE, run: async () => { const { sent, retrying, failed, muted } = await runNotifications(db, deps.push as Sender, new Date(), deps.onPushError); return { sent, retrying, failed, muted }; } }] : []),
    { name: "request.reconcile", everyMs: 30 * SECOND, run: () => payments.reconcileOpen({ all: false }) },
    { name: "request.reconcile-all", everyMs: 60 * MINUTE, run: () => payments.reconcileOpen({ all: true }) },
    // Unpaid requests past their time: closed by the hub's word, their open invoice cancelled (audit 05, P2-1).
    { name: "request.expire", everyMs: 5 * MINUTE, run: () => payments.expireLapsed() },
    { name: "tenant.sweep", everyMs: MINUTE, run: () => payments.sweepIdleTenants(deps.idleEvictMs) },
    // Group orders: fill, deadline and settlement are all recomputed from hub reads (LLD §5.2).
    { name: "campaign.reconcile", everyMs: MINUTE, run: () => payments.reconcileCampaigns() },
    { name: "auth.sweep", everyMs: 60 * MINUTE, run: async () => { await sweepExpired(db); return undefined; } },
    // A keepsake mint nobody looked at again is settled from the chain, never left minting for good (audit 05, P2-6).
    { name: "keepsake.sweep", everyMs: 5 * MINUTE, run: () => sweepMintingKeepsakes(db, (m, p) => gateway.ckb(m, p), new Date(), log) },
    // Lightning checkouts and take-outs nobody is watching follow the bridge (audit 05, P2-12).
    ...(deps.readCch ? [{ name: "lightning.sweep", everyMs: 2 * MINUTE, run: () => sweepLightning(db, deps.readCch as CchOrderStatusReader) }] : []),
    // Held money in a closed order waits for the creator's pocket; record when it returns by itself (ADR-202).
    { name: "hold.return-times", everyMs: 10 * MINUTE, run: () => recordHoldReturnTimes(db, hubPeers) },
    {
      // LLD §7 liquidity.check: an order its creator's pocket can no longer take in full is reported to her.
      name: "liquidity.check", everyMs: 10 * MINUTE,
      run: async () => {
        const due = await checkOrderRoom(db, {
          ...hubPeers,
          feeBasisPoints: Number(process.env.PLATFORM_FEE_BP ?? "100"), rusd: rusdScript(),
        });
        if (!due.length) return { short: 0 };
        if (deps.push) await dispatchNotifications(db, deps.push, due, new Date(), deps.onPushError);
        else await recordActivity(db, due);
        return { short: due.length };
      },
    },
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
    {
      name: "hub.token-funds", everyMs: 5 * MINUTE,
      run: async () => {
        const token = rusdScript();
        const contribution = BigInt(process.env.HUB_POCKET_TOKEN_CONTRIBUTION ?? "0");
        if (!token || contribution === 0n) return undefined;
        const held = await hubTokens(gateway, token);
        if (held < contribution * HUB_MIN_TOKEN_POCKETS) {
          throw new Error(`hub is low on RUSD: ${held / 100_000_000n} RUSD, enough for ${held / contribution} more RUSD pockets; new ones open send-only until it is topped up`);
        }
        return undefined;
      },
    },
    {
      // Lightning (PLAN 10.1): each creator's room to receive Lightning payments is the hub's wBTC
      // in her wBTC channel; below enough for HUB_MIN_TOKEN_POCKETS more, new ones can't receive.
      name: "hub.wbtc-funds", everyMs: 5 * MINUTE,
      run: async () => {
        const token = wbtcScript();
        const contribution = BigInt(process.env.HUB_POCKET_WBTC_CONTRIBUTION ?? "0");
        if (!token || contribution === 0n) return undefined;
        const held = await hubTokens(gateway, token);
        if (held < contribution * HUB_MIN_TOKEN_POCKETS) {
          throw new Error(`hub is low on wBTC: ${held} sats, enough for ${held / contribution} more Lightning pockets; new ones can't receive Lightning payments until it is topped up`);
        }
        return undefined;
      },
    },
  ];
}
