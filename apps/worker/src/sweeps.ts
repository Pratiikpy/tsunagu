/**
 * Worker sweeps for state that only the person's own page used to move (LLD §7, audit 05 P2-12):
 * a keepsake mint nobody looked at again, a Lightning checkout or take-out nobody is watching, and
 * group orders the creator's pocket can no longer take in full. Each reads the chain, the bridge or
 * the hub's own records, never a user's runtime, and each is safe to run twice.
 */
import { and, eq, gt, inArray, isNotNull, isNull, lt, notInArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { cchFanPaid, formatAmount, platformFee, type AssetId } from "@tsunagu/core";
import { blocks, campaignParticipants, campaigns, keepsakeClusters, keepsakes, lightningOrders, lightningPayouts, paymentRequests, pockets, type schema } from "@tsunagu/db";
import type { Due } from "@tsunagu/notify";

type Db = NodePgDatabase<typeof schema>;
type Script = { code_hash: string; hash_type: string; args: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A read-only CKB RPC call (the gateway's `ckb`). */
export type CkbRead = (method: string, params: unknown[]) => Promise<unknown>;

/** A mint is left to the buyer's own page for this long before the sweep looks at it. */
export const MINT_SETTLE_MS = 2 * MINUTE;
/** A mint the chain has never seen, or one recorded without its hash, is judged after this long. */
export const MINT_GIVE_UP_MS = 30 * MINUTE;

type TxStatus = "committed" | "pending" | "proposed" | "rejected" | "unknown";

async function txStatus(ckb: CkbRead, hash: string): Promise<TxStatus> {
  const r = (await ckb("get_transaction", [hash])) as { tx_status?: { status?: string } } | null;
  const s = r?.tx_status?.status;
  return s === "committed" || s === "pending" || s === "proposed" || s === "rejected" ? s : "unknown";
}

/** Whether a cell is still live: "live", "dead" (spent) or "unknown" (never existed, or not yet). */
async function cellStatus(ckb: CkbRead, outPoint: string): Promise<string> {
  const [txHash, index] = outPoint.split(":");
  const r = (await ckb("get_live_cell", [{ tx_hash: txHash, index: `0x${Number(index).toString(16)}` }, false])) as { status?: string } | null;
  return r?.status ?? "unknown";
}

/**
 * Keepsakes stuck in `minting` (audit 05 P2-6, finding 8). A mint with its hash follows the chain:
 * committed is live, rejected is failed. One the chain never saw, or one recorded before hashes were
 * kept, is failed only when its reserved proxy cell is still live: then nothing was minted and the
 * buyer may simply keep it again. If that cell was spent the mint may have landed under a hash we
 * don't have, so the row is left and reported for a person to settle, never guessed.
 */
export async function sweepMintingKeepsakes(db: Db, ckb: CkbRead, now = new Date(), log: (event: string, detail: Record<string, unknown>) => void = () => undefined) {
  let live = 0, failed = 0, unresolved = 0;
  const settled = new Date(now.getTime() - MINT_SETTLE_MS);
  const rows = await db.select({ id: keepsakes.id, hash: keepsakes.mintTxHash, proxy: keepsakes.proxyOutPoint, updatedAt: keepsakes.updatedAt }).from(keepsakes)
    .where(and(eq(keepsakes.status, "minting"), lt(keepsakes.updatedAt, settled))).limit(100);
  for (const r of rows) {
    const old = now.getTime() - r.updatedAt.getTime() > MINT_GIVE_UP_MS;
    const status = r.hash ? await txStatus(ckb, r.hash) : "unknown";
    if (status === "committed") {
      if ((await db.update(keepsakes).set({ status: "live" }).where(and(eq(keepsakes.id, r.id), eq(keepsakes.status, "minting"))).returning({ id: keepsakes.id })).length) live++;
      continue;
    }
    let giveUp = status === "rejected";
    if (!giveUp && status === "unknown" && old) {
      const proxy = r.proxy ? await cellStatus(ckb, r.proxy) : "unknown";
      if (proxy === "live") giveUp = true;
      else { unresolved++; log("keepsake_minting_unresolved", { keepsakeId: r.id, mintTxHash: r.hash, proxy: r.proxy, proxyStatus: proxy }); }
    }
    if (giveUp) {
      const done = await db.update(keepsakes).set({ status: "failed", proxyReservedUntil: null })
        .where(and(eq(keepsakes.id, r.id), eq(keepsakes.status, "minting"))).returning({ id: keepsakes.id });
      if (done.length) failed++;
    }
  }
  // A creator's cluster waiting on its transaction: settled the same way, so her next keepsake starts at once.
  const clusters = await db.select({ userId: keepsakeClusters.userId, hash: keepsakeClusters.txHash, updatedAt: keepsakeClusters.updatedAt }).from(keepsakeClusters)
    .where(and(eq(keepsakeClusters.status, "pending"), lt(keepsakeClusters.updatedAt, settled))).limit(100);
  for (const c of clusters) {
    const s = await txStatus(ckb, c.hash);
    const next = s === "committed" ? "live" : s === "rejected" || (s === "unknown" && now.getTime() - c.updatedAt.getTime() > MINT_GIVE_UP_MS) ? "failed" : null;
    if (next) await db.update(keepsakeClusters).set({ status: next }).where(and(eq(keepsakeClusters.userId, c.userId), eq(keepsakeClusters.txHash, c.hash), eq(keepsakeClusters.status, "pending")));
  }
  return { live, failed, unresolved };
}

/** The bridge's final states: nothing changes after these. */
const CCH_FINAL = ["Success", "Failed"];
/** Take-outs under way (her wBTC is with the bridge), and quotes she may still pay, followed for a day. */
const PAYOUT_WATCH_MS = 24 * HOUR;

/**
 * Lightning checkouts and take-outs nobody is watching (audit 05 P2-12): each order's bridge status
 * is read and kept, and when the bridge first holds a fan's payment that moment is recorded, so the
 * creator's screens and the "a payment is waiting for her" rule read the truth after the fan's page
 * has closed. The payment request itself is moved by `request.reconcile`, which reads the same order.
 */
export async function sweepLightning(db: Db, readCch: (paymentHash: string) => Promise<string | null>, now = new Date()) {
  let orders = 0, payouts = 0;
  const open = await db.select({ id: lightningOrders.paymentRequestId, hash: paymentRequests.paymentHash, cch: lightningOrders.cchStatus, fanPaidAt: lightningOrders.fanPaidAt })
    .from(lightningOrders).innerJoin(paymentRequests, eq(lightningOrders.paymentRequestId, paymentRequests.id))
    .where(and(notInArray(lightningOrders.cchStatus, CCH_FINAL), gt(paymentRequests.createdAt, new Date(now.getTime() - 2 * PAYOUT_WATCH_MS))))
    .orderBy(lightningOrders.updatedAt).limit(100);
  for (const o of open) {
    const status = await readCch(o.hash).catch(() => null);
    if (!status || status === o.cch) continue;
    const fanPaidAt = o.fanPaidAt ?? (cchFanPaid(status) ? now : null);
    await db.update(lightningOrders).set({ cchStatus: status, fanPaidAt, updatedAt: now }).where(eq(lightningOrders.paymentRequestId, o.id));
    orders++;
  }
  const outs = await db.select({ id: lightningPayouts.id, hash: lightningPayouts.paymentHash, cch: lightningPayouts.cchStatus }).from(lightningPayouts)
    .where(and(notInArray(lightningPayouts.cchStatus, CCH_FINAL), gt(lightningPayouts.createdAt, new Date(now.getTime() - PAYOUT_WATCH_MS))))
    .orderBy(lightningPayouts.updatedAt).limit(100);
  for (const p of outs) {
    const status = await readCch(p.hash).catch(() => null);
    if (!status || status === p.cch) continue;
    await db.update(lightningPayouts).set({ cchStatus: status, updatedAt: now }).where(eq(lightningPayouts.id, p.id));
    payouts++;
  }
  return { orders, payouts };
}

export interface RoomDeps {
  /** The hub's tenants with their node keys (`lsp_list_tenants`, an operator read that wakes nobody). */
  listTenants(): Promise<{ tenants: Array<{ tenant_id: string; invoice_pubkey?: string }> }>;
  /** The hub's own channels with one peer (`list_channels { pubkey }`), from the hub's side. */
  peerChannels(pubkey: string): Promise<unknown>;
  /** The platform fee in basis points (PLATFORM_FEE_BP): what a held payment brings is the price less it. */
  feeBasisPoints: number;
  /** The token RUSD orders are paid in, or null where there is none. */
  rusd: Script | null;
}

type HubChannel = { state: { state_name: string }; local_balance: string; funding_udt_type_script?: Script | null };

function sameScript(a: Script | null | undefined, b: Script | null): boolean {
  if (!a || !b) return !a && !b;
  return a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();
}

/**
 * The hub's liquidity check (LLD §7 `liquidity.check`): for every group order or goal still taking
 * joins, what its creator's pocket can still receive (the hub's side of her ready channel in the
 * order's asset, from the hub's own records) against what the order still needs to fill. When the room
 * is short, the creator is told once a day: the joins past it would be refused (ADR-23) or wait at the
 * hub. Publishing already refuses an order that doesn't fit; this catches room that shrank since, as
 * other payments came in.
 */
export async function checkOrderRoom(db: Db, deps: RoomDeps, now = new Date()): Promise<Due[]> {
  const live = await db.select({
    id: campaigns.id, kind: campaigns.kind, target: campaigns.targetCount, targetAmount: campaigns.targetAmount, unit: campaigns.unitPriceMinor,
    creatorId: blocks.userId, title: blocks.title, currency: blocks.currency,
  }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(campaigns.status, "open"), inArray(campaigns.kind, ["group_order", "goal"]), gt(campaigns.deadlineAt, now)));
  if (!live.length) return [];
  const { tenants } = await deps.listTenants();
  const keyOf = new Map(tenants.filter((t) => t.invoice_pubkey).map((t) => [t.tenant_id, t.invoice_pubkey as string]));
  const channelsOf = new Map<string, HubChannel[]>();
  const day = now.toISOString().slice(0, 10);
  const out: Due[] = [];
  for (const c of live) {
    const [pocket] = await db.select({ tenantId: pockets.tenantId }).from(pockets)
      .where(and(eq(pockets.userId, c.creatorId), eq(pockets.role, "main"), eq(pockets.status, "active"), isNotNull(pockets.tokenCiphertext)));
    const pubkey = pocket ? keyOf.get(pocket.tenantId) : undefined;
    if (!pubkey) continue;
    const asset: AssetId = c.currency === "rusd" ? "rusd" : "ckb";
    const udt = asset === "rusd" ? deps.rusd : null;
    if (asset === "rusd" && !udt) continue;
    if (!channelsOf.has(pubkey)) channelsOf.set(pubkey, ((await deps.peerChannels(pubkey).catch(() => null)) as { channels?: HubChannel[] } | null)?.channels ?? []);
    const ready = (channelsOf.get(pubkey) ?? []).filter((ch) => ch.state.state_name === "ChannelReady" && sameScript(ch.funding_udt_type_script ?? null, udt));
    if (!ready.length) continue; // no channel to read: publish and join already say so
    const room = ready.reduce((max, ch) => (BigInt(ch.local_balance) > max ? BigInt(ch.local_balance) : max), 0n);
    // What is already held is in her channel; what is still to come must fit the room left.
    const held = await db.select({ amount: paymentRequests.assetAmount }).from(campaignParticipants)
      .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
      .where(and(eq(campaignParticipants.campaignId, c.id), inArray(paymentRequests.status, ["held", "paid", "waiting"])));
    const heldNet = held.reduce((s, h) => s + h.amount, 0n);
    const unitNet = c.unit && c.unit > 0n ? platformFee(c.unit, deps.feeBasisPoints).payeeAmount : 0n;
    const needed = c.kind === "goal"
      ? (c.targetAmount !== null && c.targetAmount > 0n ? (platformFee(c.targetAmount, deps.feeBasisPoints).payeeAmount - heldNet) : 0n)
      : BigInt(Math.max(0, (c.target ?? 0) - held.length)) * unitNet;
    if (needed <= 0n || room >= needed) continue;
    out.push({
      userId: c.creatorId, kind: "order.room_short", subject: `${c.id}:room:${day}`,
      message: {
        title: `${c.title.trim() || "Your order"} can't take every join right now`,
        body: `Your pocket can receive ${formatAmount(room, asset)} more and the ${c.kind === "goal" ? "goal" : "order"} still needs ${formatAmount(needed, asset)}. Take some money out of your pocket to make room.`,
        url: `/home/orders/${c.id}`, tag: `order-${c.id}`,
      },
    });
  }
  return out;
}

/**
 * When each hold in a closed order comes back at the latest (audit 05 P2-9, ADR-202). Giving a hold
 * back is a channel update the creator's own pocket must sign (fiber-lib: removing a TLC waits on
 * the external signer), so while her pocket is closed the money waits, and nobody can release it
 * sooner; the hub fails it back by itself only once its lock time runs out. That time is read from
 * the hub's own side of her channel (an operator read: her runtime is never woken, which would keep
 * it awake while it holds TLCs and strand her later sales, ADR-157) and kept on the request
 * (`lock_expires_at`), so the fan's screens and pushes can name the real date.
 */
export async function recordHoldReturnTimes(db: Db, deps: Pick<RoomDeps, "listTenants" | "peerChannels">): Promise<{ recorded: number }> {
  const rows = await db.select({ id: paymentRequests.id, hash: paymentRequests.paymentHash, payee: paymentRequests.payeeUserId }).from(campaignParticipants)
    .innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id))
    .innerJoin(paymentRequests, eq(campaignParticipants.paymentRequestId, paymentRequests.id))
    .where(and(eq(campaigns.status, "closing"), inArray(paymentRequests.status, ["held", "waiting"]), eq(paymentRequests.kind, "hold"), isNull(paymentRequests.lockExpiresAt)))
    .limit(200);
  if (!rows.length) return { recorded: 0 };
  const { tenants } = await deps.listTenants();
  const keyOf = new Map(tenants.filter((t) => t.invoice_pubkey).map((t) => [t.tenant_id, t.invoice_pubkey as string]));
  const tlcsOf = new Map<string, Array<{ payment_hash: string; expiry: string | number }>>();
  let recorded = 0;
  for (const r of rows) {
    const [pocket] = await db.select({ tenantId: pockets.tenantId }).from(pockets)
      .where(and(eq(pockets.userId, r.payee), eq(pockets.role, "main"), eq(pockets.status, "active")));
    const pubkey = pocket ? keyOf.get(pocket.tenantId) : undefined;
    if (!pubkey) continue;
    if (!tlcsOf.has(pubkey)) {
      const res = (await deps.peerChannels(pubkey).catch(() => null)) as { channels?: Array<{ pending_tlcs?: Array<{ payment_hash: string; expiry: string | number }> }> } | null;
      tlcsOf.set(pubkey, (res?.channels ?? []).flatMap((c) => c.pending_tlcs ?? []));
    }
    const tlc = (tlcsOf.get(pubkey) ?? []).find((t) => t.payment_hash.toLowerCase() === r.hash.toLowerCase());
    if (!tlc) continue;
    let ms: number;
    try { ms = Number(BigInt(tlc.expiry)); } catch { continue; }
    if (!Number.isFinite(ms) || ms <= 0) continue;
    const done = await db.update(paymentRequests).set({ lockExpiresAt: new Date(ms) })
      .where(and(eq(paymentRequests.id, r.id), isNull(paymentRequests.lockExpiresAt))).returning({ id: paymentRequests.id });
    recorded += done.length;
  }
  return { recorded };
}
