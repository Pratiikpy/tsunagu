/**
 * The worker's sweeps (audit 05 P2-12) against a real PostgreSQL, with the chain, the bridge and the
 * hub stood in: a stuck keepsake mint is settled from the chain and never guessed, an unwatched
 * Lightning order or take-out follows the bridge, and a group order its creator's pocket can no
 * longer take in full is reported to her.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import {
  blocks, campaignParticipants, campaigns, keepsakeClusters, keepsakes, lightningOrders, lightningPayouts, paymentRequests, pockets, schema, users,
} from "@tsunagu/db";
import { checkOrderRoom, MINT_GIVE_UP_MS, recordHoldReturnTimes, sweepLightning, sweepMintingKeepsakes } from "../src/sweeps.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_worker_sweeps_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../../packages/db/migrations" });
}, 30_000);
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

let seq = 0;
const hex = () => `0x${(++seq).toString(16).padStart(64, "0")}`;
const MIN = 60_000;
const CKB = 100_000_000n;

async function user(handle: string) {
  const [u] = await db.insert(users).values({ handle, displayName: handle }).returning({ id: users.id });
  return u!.id;
}

async function request(payee: string, v: { payer?: string | null; status?: "open" | "waiting" | "held" | "paid"; kind?: "instant" | "hold"; amount?: bigint; purpose?: string; hash?: string; createdAt?: Date }) {
  const h = v.hash ?? hex();
  const [r] = await db.insert(paymentRequests).values({
    payeeUserId: payee, payerUserId: v.payer ?? null, purpose: v.purpose ?? "unlock", paymentHash: h, invoiceAddress: "fibd1", assetId: "ckb", assetAmount: v.amount ?? CKB,
    kind: v.kind ?? "instant", status: v.status ?? "paid", expiresAt: new Date(Date.now() + 60 * MIN), platformFee: 0n, idempotencyKey: `k-${h}`,
    ...(v.kind === "hold" ? { holdDeadlineAt: new Date(Date.now() + 3 * 24 * 60 * MIN) } : {}), ...(v.createdAt ? { createdAt: v.createdAt } : {}),
  }).returning({ id: paymentRequests.id });
  return { id: r!.id, hash: h };
}

/** A chain that knows some transactions and some live cells. */
function chain(txs: Record<string, string>, liveCells: Set<string>) {
  return async (method: string, params: unknown[]) => {
    if (method === "get_transaction") { const s = txs[params[0] as string]; return s ? { tx_status: { status: s } } : { tx_status: { status: "unknown" } }; }
    if (method === "get_live_cell") { const o = params[0] as { tx_hash: string; index: string }; return { status: liveCells.has(`${o.tx_hash}:${Number(o.index)}`) ? "live" : "dead" }; }
    throw new Error(`unexpected ${method}`);
  };
}

describe("sweepMintingKeepsakes", () => {
  test("follows the chain, fails only a mint whose proxy cell is still unspent, and leaves the rest for a person", async () => {
    const buyer = await user("ks_buyer"), maker = await user("ks_maker");
    const old = new Date(Date.now() - MINT_GIVE_UP_MS - MIN);
    const recent = new Date(Date.now() - 5 * MIN);
    async function minting(hash: string | null, proxy: string, at: Date) {
      const req = await request(maker, { payer: buyer });
      const [k] = await db.insert(keepsakes).values({
        paymentRequestId: req.id, ownerUserId: buyer, creatorUserId: maker, kind: "unlock", network: "dev", status: "minting",
        content: "0x00", itemDescriptor: "x", capacity: 300n * CKB, buyerLock: {}, proxyOutPoint: proxy, mintTxHash: hash, sporeId: hash ? hex() : null,
      }).returning({ id: keepsakes.id });
      await db.update(keepsakes).set({ updatedAt: at }).where(eq(keepsakes.id, k!.id));
      return k!.id;
    }
    const proxy = (n: number) => `${hex()}:${n}`;
    const committedTx = hex(), rejectedTx = hex(), lostTx = hex(), poolTx = hex();
    const pLost = proxy(0), pLegacySpent = proxy(1), pLegacyLive = proxy(2);
    const committed = await minting(committedTx, proxy(3), recent);
    const rejected = await minting(rejectedTx, proxy(4), recent);
    const inPool = await minting(poolTx, proxy(5), old);
    const lost = await minting(lostTx, pLost, old); // never seen by the chain, proxy unspent
    const legacyLive = await minting(null, pLegacyLive, old); // no hash kept, proxy unspent
    const legacySpent = await minting(null, pLegacySpent, old); // no hash kept, proxy spent: can't know
    const tooSoon = await minting(null, proxy(6), new Date());
    const unresolvedLog: unknown[] = [];
    const ckb = chain({ [committedTx]: "committed", [rejectedTx]: "rejected", [poolTx]: "pending" }, new Set([pLost, pLegacyLive]));
    const r = await sweepMintingKeepsakes(db, ckb, new Date(), (_e, d) => unresolvedLog.push(d));
    const statusOf = async (id: string) => (await db.select({ s: keepsakes.status }).from(keepsakes).where(eq(keepsakes.id, id)))[0]!.s;
    expect(await statusOf(committed)).toBe("live");
    expect(await statusOf(rejected)).toBe("failed");
    expect(await statusOf(inPool)).toBe("minting");
    expect(await statusOf(lost)).toBe("failed");
    expect(await statusOf(legacyLive)).toBe("failed");
    expect(await statusOf(legacySpent)).toBe("minting");
    expect(await statusOf(tooSoon)).toBe("minting");
    expect(r).toEqual({ live: 1, failed: 3, unresolved: 1 });
    expect(unresolvedLog).toHaveLength(1);
    // Running again changes nothing.
    expect(await sweepMintingKeepsakes(db, ckb)).toEqual({ live: 0, failed: 0, unresolved: 1 });
  });

  test("a creator's pending cluster becomes live once its transaction is committed", async () => {
    const maker = await user("ks_cluster");
    const tx = hex();
    await db.insert(keepsakeClusters).values({ userId: maker, network: "dev", clusterId: hex(), txHash: tx, status: "pending" });
    await db.update(keepsakeClusters).set({ updatedAt: new Date(Date.now() - 5 * MIN) }).where(eq(keepsakeClusters.userId, maker));
    await sweepMintingKeepsakes(db, chain({ [tx]: "committed" }, new Set()));
    expect((await db.select().from(keepsakeClusters).where(eq(keepsakeClusters.userId, maker)))[0]!.status).toBe("live");
  });
});

describe("sweepLightning", () => {
  test("keeps each unwatched order and take-out in step with the bridge, and records when the fan paid", async () => {
    const maker = await user("ln_maker");
    const paying = await request(maker, { status: "open", purpose: "tip" });
    const done = await request(maker, { status: "paid", purpose: "tip" });
    const order = (id: string, cch: string) => db.insert(lightningOrders).values({
      paymentRequestId: id, accessKeyHash: "h", clientKey: "c", bolt11: "lntb1", amountSats: 1000n, feeSats: 10n, cchStatus: cch, priceAsset: "ckb", priceAmount: CKB,
    });
    await order(paying.id, "Pending");
    await order(done.id, "Success");
    const outHash = hex(), staleOutHash = hex();
    await db.insert(lightningPayouts).values({ userId: maker, paymentHash: outHash, destination: "lntb1x", fiberInvoice: "fibt1", amountSats: 500n, feeSats: 5n, cchStatus: "IncomingAccepted" });
    await db.insert(lightningPayouts).values({ userId: maker, paymentHash: staleOutHash, destination: "lntb1y", fiberInvoice: "fibt1", amountSats: 500n, feeSats: 5n, cchStatus: "Pending",
      createdAt: new Date(Date.now() - 2 * 24 * 60 * MIN) });
    const asked: string[] = [];
    const bridge = async (h: string) => { asked.push(h); return h === paying.hash ? "IncomingAccepted" : h === outHash ? "Success" : "Pending"; };
    const r = await sweepLightning(db, bridge);
    expect(r).toEqual({ orders: 1, payouts: 1 });
    const [o] = await db.select().from(lightningOrders).where(eq(lightningOrders.paymentRequestId, paying.id));
    expect(o!.cchStatus).toBe("IncomingAccepted");
    expect(o!.fanPaidAt).not.toBeNull();
    expect((await db.select().from(lightningPayouts).where(eq(lightningPayouts.paymentHash, outHash)))[0]!.cchStatus).toBe("Success");
    // Final orders and take-outs older than a day are not asked about.
    expect(asked).not.toContain(done.hash);
    expect(asked).not.toContain(staleOutHash);
  });
});

describe("checkOrderRoom", () => {
  test("tells a creator once a day when her pocket can't take what her order still needs", async () => {
    const maker = await user("room_maker"), fan = await user("room_fan");
    const tenant = hex();
    await db.insert(pockets).values({ userId: maker, rootSignerPubkey: hex(), tenantId: tenant, tokenCiphertext: "sealed" });
    async function order(target: number, unit: bigint, title: string) {
      const [b] = await db.insert(blocks).values({ userId: maker, type: "group_order", position: 0, status: "live", title, currency: "ckb" }).returning({ id: blocks.id });
      const [c] = await db.insert(campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: target, unitPriceMinor: unit, deadlineAt: new Date(Date.now() + 3 * 24 * 60 * MIN), status: "open" })
        .returning({ id: campaigns.id });
      return c!.id;
    }
    const short = await order(10, 100n * CKB, "Big print run"); // needs 9 more x 99 CKB = 891 CKB
    const fits = await order(3, 100n * CKB, "Small run"); // needs 2 more x 99 CKB = 198 CKB
    const held = await request(maker, { payer: fan, status: "held", kind: "hold", amount: 99n * CKB, purpose: "group_order" });
    await db.insert(campaignParticipants).values({ campaignId: short, payerUserId: fan, paymentRequestId: held.id, status: "held", pledge: {} });
    const deps = {
      listTenants: async () => ({ tenants: [{ tenant_id: tenant, invoice_pubkey: "02aa" }] }),
      peerChannels: async () => ({ channels: [{ state: { state_name: "ChannelReady" }, local_balance: `0x${(500n * CKB).toString(16)}`, funding_udt_type_script: null }] }),
      feeBasisPoints: 100, rusd: null,
    };
    const now = new Date();
    const due = await checkOrderRoom(db, deps, now);
    expect(due.map((d) => d.subject)).toEqual([`${short}:room:${now.toISOString().slice(0, 10)}`]);
    expect(due[0]!.userId).toBe(maker);
    expect(due[0]!.kind).toBe("order.room_short");
    expect(due[0]!.message.body).toMatch(/500 CKB/);
    expect(due[0]!.message.body).toMatch(/891 CKB/);
    expect(fits).toBeTruthy();
    // No channel the hub can read: nothing is said (publishing and joining already explain it).
    expect(await checkOrderRoom(db, { ...deps, peerChannels: async () => ({ channels: [] }) }, now)).toEqual([]);
  });
});

describe("recordHoldReturnTimes", () => {
  test("a hold in a closed order gets the date it comes back by, read from the hub's own side of the channel", async () => {
    const maker = await user("ret_maker"), fan = await user("ret_fan");
    const tenant = hex();
    await db.insert(pockets).values({ userId: maker, rootSignerPubkey: hex(), tenantId: tenant, tokenCiphertext: "sealed" });
    const [b] = await db.insert(blocks).values({ userId: maker, type: "group_order", position: 0, status: "live", title: "Closed run", currency: "ckb" }).returning({ id: blocks.id });
    const [c] = await db.insert(campaigns).values({ blockId: b!.id, kind: "group_order", targetCount: 5, unitPriceMinor: CKB, deadlineAt: new Date(Date.now() - 60 * MIN), status: "closing", closedReason: "deadline" })
      .returning({ id: campaigns.id });
    const held = await request(maker, { payer: fan, status: "held", kind: "hold", purpose: "group_order" });
    const unknown = await request(maker, { payer: fan, status: "held", kind: "hold", purpose: "group_order" });
    await db.insert(campaignParticipants).values({ campaignId: c!.id, payerUserId: fan, paymentRequestId: held.id, status: "held", pledge: {} });
    await db.insert(campaignParticipants).values({ campaignId: c!.id, payerUserId: null, paymentRequestId: unknown.id, status: "held", pledge: {} });
    const expiry = Date.UTC(2026, 11, 12, 19, 34, 17);
    const peers: string[] = [];
    const deps = {
      listTenants: async () => ({ tenants: [{ tenant_id: tenant, invoice_pubkey: "02bb" }] }),
      peerChannels: async (pk: string) => { peers.push(pk); return { channels: [{ pending_tlcs: [{ payment_hash: held.hash.toUpperCase().replace("0X", "0x"), expiry: `0x${expiry.toString(16)}` }] }] }; },
    };
    expect(await recordHoldReturnTimes(db, deps)).toEqual({ recorded: 1 });
    const [row] = await db.select({ at: paymentRequests.lockExpiresAt }).from(paymentRequests).where(eq(paymentRequests.id, held.id));
    expect(row!.at!.getTime()).toBe(expiry);
    // One hub read per creator, not per hold; a hold the hub doesn't show is left unknown.
    expect(peers).toEqual(["02bb"]);
    const [other] = await db.select({ at: paymentRequests.lockExpiresAt }).from(paymentRequests).where(eq(paymentRequests.id, unknown.id));
    expect(other!.at).toBeNull();
    expect(await recordHoldReturnTimes(db, deps)).toEqual({ recorded: 0 });
  });
});
