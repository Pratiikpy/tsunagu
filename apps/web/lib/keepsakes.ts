import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ccc } from "@ckb-ccc/core";
import { spore } from "@ckb-ccc/spore";
import { packRawSporeData } from "@ckb-ccc/spore/advanced";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import {
  assetOf, encodeKeepsakeContent, keepsakeCapacity, keepsakeProportionate, paidInShannons, keepsakeChallengeMessage, keepsakeChallengeProblem, keepsakeItemDescriptor,
  KEEPSAKE_CHALLENGE_TTL_MS, KEEPSAKE_CONTENT_TYPE, nextPeriodEnd, sha256Hex, shopConfigFromJson, unlockConfigFromJson, type KeepsakeKind,
} from "@tsunagu/core";
import { blocks, hashPool, keepsakeChallenges, keepsakeClusters, keepsakeEvents, keepsakes, mediaAssets, paymentRequests, receipts, shopOrders, users, withSessionLock } from "@tsunagu/db";
import {
  chainClient, checkHolderTx, checkMintTx, clusterInfo, KeepsakeTxError, lockFromSignature, outPointText, PROXY_CELL_DATA,
  publicScripts, scriptJson, sporeInfo, type ChainScriptInfo, type KeepsakeChainConfig,
} from "./keepsake-chain";
import { db, dbPool, decryptToken, encryptToken, gateway, log, payments, pocketSettings } from "./server";
import { currentRates } from "./rates";

/**
 * Owned receipts (PLAN 10.4), the server's side: the issuer key that owns every creator's cluster,
 * the pool of proxy cells mints spend, the checks before co-signing a mint, holder proofs, and the
 * relay for gifts and melts. The chain (through the CKB node and its indexer) is the truth for who
 * holds a keepsake; the database only links receipts to Spores.
 */

/** A refusal whose message is safe to show, with the HTTP status to answer it with. */
export class KeepsakeError extends Error {
  override readonly name = "KeepsakeError";
  constructor(public readonly status: number, message: string) { super(message); }
}

/** The issuer's proxy cells: each mint spends one and gives it back, so mints run side by side. */
const POOL_TARGET = 4;
const PROXY_CAPACITY = 70n * 100_000_000n;
/** How long a buyer has to sign once a proxy cell is set aside for them. */
const RESERVE_MS = 10 * 60_000;
/** Dev chain: the issuer is topped up to this from the dev funder when it runs low. */
const DEV_ISSUER_FLOOR = 1_500n * 100_000_000n;
const DEV_ISSUER_TOP_UP = 5_000n * 100_000_000n;
const ISSUER_LOCK_KEY = 0x7473_6b70; // "tskp": the advisory lock serialising the issuer's own spending

interface ServerConfig {
  chain: KeepsakeChainConfig;
  issuerKey: string;
}

function readIssuerKey(): string | null {
  const inline = process.env.KEEPSAKE_ISSUER_KEY?.trim();
  const file = process.env.KEEPSAKE_ISSUER_KEY_FILE?.trim();
  let key = inline || null;
  if (!key && file) {
    try { key = readFileSync(resolve(process.cwd(), file), "utf8").trim(); } catch { return null; }
  }
  if (!key) return null;
  if (!key.startsWith("0x")) key = `0x${key}`;
  if (!/^0x[0-9a-f]{64}$/i.test(key)) throw new Error("The keepsake issuer key is not 32 bytes of hex");
  return key.toLowerCase();
}

function cellDepSetting(name: string): { txHash: string; index: number } | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const m = /^(0x[0-9a-f]{64}):(\d{1,3})$/.exec(raw);
  if (!m) throw new Error(`${name} is not <tx hash>:<index>`);
  return { txHash: m[1] as string, index: Number(m[2]) };
}

async function rawCkb(method: string, params: unknown[]): Promise<unknown> {
  const r = await fetch(process.env.CKB_RPC_URL as string, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: unknown; error?: unknown };
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

/**
 * The dev chain's scripts, read once. Its Spore and Cluster code cells are named in settings; each
 * cell's data must hash to the code hash CCC publishes for testnet, the same binaries (FINDINGS), so
 * a wrong setting is refused rather than trusted.
 */
async function devChainConfig(): Promise<KeepsakeChainConfig | null> {
  const sporeDep = cellDepSetting("KEEPSAKE_SPORE_CELL_DEP");
  const clusterDep = cellDepSetting("KEEPSAKE_CLUSTER_CELL_DEP");
  if (!sporeDep || !clusterDep) return null;
  const testnet = publicScripts("testnet");
  for (const [dep, info] of [[sporeDep, testnet.spore], [clusterDep, testnet.cluster]] as const) {
    const live = (await rawCkb("get_live_cell", [{ tx_hash: dep.txHash, index: `0x${dep.index.toString(16)}` }, true])) as { status: string; cell?: { data?: { hash?: string } } };
    if (live.status !== "live" || live.cell?.data?.hash !== info.codeHash) throw new Error(`The dev chain's ${info === testnet.spore ? "Spore" : "Cluster"} cell doesn't hold the expected binary`);
  }
  const genesis = (await rawCkb("get_block_by_number", ["0x0"])) as { transactions: Array<{ hash: string }> };
  const code = (d: { txHash: string; index: number }, i: ChainScriptInfo): ChainScriptInfo => ({ codeHash: i.codeHash, hashType: i.hashType, cellDeps: [{ txHash: d.txHash, index: d.index, depType: "code" }] });
  return {
    network: "dev", spore: code(sporeDep, testnet.spore), cluster: code(clusterDep, testnet.cluster),
    devSecpDepGroup: { txHash: (genesis.transactions[1] as { hash: string }).hash, index: 0 },
  };
}

const globalForKeepsakes = globalThis as unknown as { tsunaguKeepsakeConfig?: Promise<ServerConfig | null> };

/** This deployment's keepsake settings, or null when keepsakes are off (the feature is then hidden). */
export function keepsakeServerConfig(): Promise<ServerConfig | null> {
  globalForKeepsakes.tsunaguKeepsakeConfig ??= (async () => {
    const issuerKey = readIssuerKey();
    if (!issuerKey || !process.env.CKB_RPC_URL) return null;
    const network = pocketSettings.network;
    const chain = network === "dev" ? await devChainConfig() : { network, ...publicScripts(network) };
    return chain ? { chain, issuerKey } : null;
  })().catch((e: unknown) => {
    log.error("keepsake_config_failed", { error: String(e) });
    globalForKeepsakes.tsunaguKeepsakeConfig = undefined;
    return null;
  });
  return globalForKeepsakes.tsunaguKeepsakeConfig;
}

async function required(): Promise<ServerConfig> {
  const cfg = await keepsakeServerConfig();
  if (!cfg) throw new KeepsakeError(404, "Keeping receipts on chain isn't available here.");
  return cfg;
}

const globalForClient = globalThis as unknown as { tsunaguKeepsakeClient?: ccc.Client };
/** One server client, so CCC's cache knows what this server already spent and made. */
function serverClient(cfg: ServerConfig): ccc.Client {
  return (globalForClient.tsunaguKeepsakeClient ??= chainClient(cfg.chain, process.env.CKB_RPC_URL as string));
}
const issuerOf = (cfg: ServerConfig) => new ccc.SignerCkbPrivateKey(serverClient(cfg), cfg.issuerKey);

export async function issuerLock(cfg: ServerConfig): Promise<ccc.Script> {
  return (await issuerOf(cfg).getRecommendedAddressObj()).script;
}

/**
 * Run issuer-funded work one at a time across every server process. The lock is a session lock on a
 * connection of its own, not a transaction (ADR-200): the work waits on the chain (a send, a dev-chain
 * top-up committing) and no transaction may stay open across that. What the work records is committed
 * as it goes, before the lock is released. A caller that waits past the statement limit is told to
 * try again.
 */
async function withIssuerLock<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await withSessionLock(dbPool(), ISSUER_LOCK_KEY, work);
  } catch (e) {
    if ((e as { code?: string }).code === "57014") throw new KeepsakeError(503, "Keeping receipts on chain is busy for a moment. Nothing was taken; try again.");
    throw e;
  }
}

async function balanceOf(client: ccc.Client, lock: ccc.Script): Promise<bigint> {
  return client.getBalance([lock]);
}

/** Dev chain only: top up an account from the dev funder (the dev chain's own genesis test key). */
export async function devFund(cfg: ServerConfig, lock: ccc.Script, floor: bigint, amount: bigint): Promise<string | null> {
  const funderKey = process.env.DEV_KEEPSAKE_FUNDER_KEY?.trim();
  if (cfg.chain.network !== "dev" || !gateway.dev || !funderKey) return null;
  const client = serverClient(cfg);
  if ((await balanceOf(client, lock)) >= floor) return null;
  const funder = new ccc.SignerCkbPrivateKey(client, funderKey.startsWith("0x") ? funderKey : `0x${funderKey}`);
  const tx = ccc.Transaction.from({ outputs: [{ lock, capacity: amount }] });
  await tx.completeInputsByCapacity(funder);
  await tx.completeFeeBy(funder);
  return client.sendTransaction(await funder.signTransaction(tx));
}

/** Wait until a transaction is committed (true), rejected (false) or the time runs out (null). */
export async function waitCommitted(cfg: ServerConfig, hash: string, ms: number): Promise<boolean | null> {
  const client = serverClient(cfg);
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const r = await client.getTransaction(hash).catch(() => undefined);
    if (r?.status === "committed") return true;
    if (r?.status === "rejected") return false;
    await nudgeDevChain(cfg);
    await new Promise((res) => setTimeout(res, 1000));
  }
  return null;
}

/**
 * Dev chain only: mine one block, so a keepsake transaction waiting there lands without a separate
 * miner (the dev chain mines only on request). Never on testnet or mainnet: the gateway refuses it.
 */
async function nudgeDevChain(cfg: ServerConfig): Promise<void> {
  if (cfg.chain.network === "dev" && gateway.dev) await gateway.ckb("generate_block", []).catch(() => undefined);
}

async function txStatus(cfg: ServerConfig, hash: string): Promise<"committed" | "pending" | "rejected" | "unknown"> {
  const r = await serverClient(cfg).getTransaction(hash).catch(() => undefined);
  if (r && r.status !== "committed" && r.status !== "rejected" && r.status !== "unknown") await nudgeDevChain(cfg);
  if (!r) return "unknown";
  return r.status === "committed" ? "committed" : r.status === "rejected" ? "rejected" : r.status === "unknown" ? "unknown" : "pending";
}

// ---- The issuer's proxy cells ----

async function reservedProxies(): Promise<Set<string>> {
  const rows = await db.select({ p: keepsakes.proxyOutPoint }).from(keepsakes)
    .where(or(eq(keepsakes.status, "minting"), and(eq(keepsakes.status, "preparing"), gt(keepsakes.proxyReservedUntil, new Date()))));
  return new Set(rows.map((r) => r.p).filter((p): p is string => Boolean(p)));
}

async function freeProxies(cfg: ServerConfig): Promise<ccc.Cell[]> {
  const client = serverClient(cfg);
  const lock = await issuerLock(cfg);
  const taken = await reservedProxies();
  const out: ccc.Cell[] = [];
  for await (const cell of client.findCellsByLock(lock, null, true)) {
    if (cell.outputData === PROXY_CELL_DATA && !cell.cellOutput.type && !taken.has(outPointText(cell.outPoint))) out.push(cell);
    if (out.length >= POOL_TARGET * 2) break;
  }
  return out;
}

/** Add proxy outputs to an issuer transaction until the pool would be back at its target. */
function addProxyOutputs(tx: ccc.Transaction, lock: ccc.Script, count: number): void {
  for (let i = 0; i < count; i++) tx.addOutput({ lock, capacity: PROXY_CAPACITY }, PROXY_CELL_DATA);
}

/** Pay for issuer work: dev chain tops up first; elsewhere an empty issuer pauses keepsakes. */
async function fundIssuer(cfg: ServerConfig, needed: bigint): Promise<void> {
  const lock = await issuerLock(cfg);
  const sent = await devFund(cfg, lock, DEV_ISSUER_FLOOR, DEV_ISSUER_TOP_UP);
  if (sent) await waitCommitted(cfg, sent, 60_000);
  const have = await balanceOf(serverClient(cfg), lock);
  if (have < needed) {
    log.error("keepsake_issuer_unfunded", { address: (await issuerOf(cfg).getRecommendedAddress()), have: have.toString(), needed: needed.toString() });
    throw new KeepsakeError(503, "Keeping receipts on chain is paused for a moment. Nothing was taken; try again later.");
  }
}

async function signIssuerTx(cfg: ServerConfig, tx: ccc.Transaction): Promise<ccc.Transaction> {
  const issuer = issuerOf(cfg);
  await tx.completeFeeBy(issuer);
  return issuer.signTransaction(tx);
}

async function sendIssuerTx(cfg: ServerConfig, tx: ccc.Transaction): Promise<string> {
  return serverClient(cfg).sendTransaction(await signIssuerTx(cfg, tx));
}

/**
 * Set a free proxy cell aside for one mint, refilling the pool when it has run dry, and record the
 * reservation (`record`) before the issuer lock is released (audit 05, P2-5): two mints can no
 * longer be handed the same cell. Reservations that ran out first give their cells back.
 */
async function reserveProxy<T>(cfg: ServerConfig, record: (proxy: string) => Promise<T>): Promise<T | null> {
  return withIssuerLock(async () => {
    await db.update(keepsakes).set({ proxyOutPoint: null })
      .where(and(eq(keepsakes.status, "preparing"), isNotNull(keepsakes.proxyOutPoint), lte(keepsakes.proxyReservedUntil, new Date())));
    const free = await freeProxies(cfg);
    if (free[0]) return record(outPointText(free[0].outPoint));
    await fundIssuer(cfg, PROXY_CAPACITY * BigInt(POOL_TARGET) + 100_000_000n);
    const tx = ccc.Transaction.from({});
    addProxyOutputs(tx, await issuerLock(cfg), POOL_TARGET);
    await sendIssuerTx(cfg, tx);
    // The new cells are in CCC's cache at once (the node takes a transaction spending them).
    const again = await freeProxies(cfg);
    return again[0] ? record(outPointText(again[0].outPoint)) : null;
  });
}

// ---- Clusters ----

/** New creator clusters the issuer makes per day (KEEPSAKE_CLUSTERS_PER_DAY, 20 unless set; audit 06, L7). */
export function keepsakeClustersPerDay(): number {
  const raw = process.env.KEEPSAKE_CLUSTERS_PER_DAY?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) : 20;
}

/** The creator's cluster, made by the issuer when she first needs one. Null while it is on its way. */
async function ensureCluster(cfg: ServerConfig, creatorUserId: string): Promise<string | null> {
  const [row] = await db.select().from(keepsakeClusters).where(eq(keepsakeClusters.userId, creatorUserId));
  if (row?.status === "live" && row.network === cfg.chain.network) return row.clusterId;
  if (row?.status === "pending" && row.network === cfg.chain.network) {
    const status = await txStatus(cfg, row.txHash);
    if (status === "committed") {
      await db.update(keepsakeClusters).set({ status: "live" }).where(eq(keepsakeClusters.userId, creatorUserId));
      return row.clusterId;
    }
    if (status === "pending") return null;
    await db.update(keepsakeClusters).set({ status: "failed" }).where(eq(keepsakeClusters.userId, creatorUserId));
  }
  const [creator] = await db.select({ name: users.displayName, handle: users.handle }).from(users).where(eq(users.id, creatorUserId));
  const name = (creator?.name || creator?.handle || "a creator").slice(0, 60);
  await withIssuerLock(async () => {
    const [again] = await db.select().from(keepsakeClusters).where(eq(keepsakeClusters.userId, creatorUserId));
    if (again && again.status !== "failed" && again.network === cfg.chain.network) return;
    // Each new cluster locks the issuer's CKB for good, so new ones are capped per day (audit 06, L7):
    // throwaway creators can't drain the issuer. Counted under the issuer lock, so no burst slips past.
    if (cfg.chain.network !== "dev") {
      const [made] = await db.select({ n: sql<number>`count(*)::int` }).from(keepsakeClusters)
        .where(and(eq(keepsakeClusters.network, cfg.chain.network), sql`${keepsakeClusters.status} <> 'failed'`, gt(keepsakeClusters.updatedAt, new Date(Date.now() - 86_400_000))));
      if ((made?.n ?? 0) >= keepsakeClustersPerDay()) {
        log.error("keepsake_cluster_capped", { creatorUserId, perDay: keepsakeClustersPerDay() });
        throw new KeepsakeError(429, "Tsunagu has started as many creators' keepsake collections as it can today. Try again tomorrow; your receipt stays yours.");
      }
    }
    await fundIssuer(cfg, 500n * 100_000_000n);
    const issuer = issuerOf(cfg);
    const { tx, id } = await spore.createSporeCluster({
      signer: issuer, scriptInfo: clusterInfo(cfg.chain),
      data: { name: `Tsunagu · ${name}`, description: `Receipts kept on chain from ${name}'s page on Tsunagu.` },
    });
    const free = await freeProxies(cfg);
    if (free.length < POOL_TARGET) addProxyOutputs(tx, await issuerLock(cfg), POOL_TARGET - free.length);
    // Recorded before it is sent (ADR-200): a crash or a lost answer after the send still leaves a
    // row naming the transaction, which the next look settles from the chain, instead of a cluster
    // the issuer paid for that nobody knows about (and a second one made on the next try).
    const signed = await signIssuerTx(cfg, tx);
    const hash = signed.hash();
    await db.insert(keepsakeClusters).values({ userId: creatorUserId, network: cfg.chain.network, clusterId: id, txHash: hash, status: "pending" })
      .onConflictDoUpdate({ target: keepsakeClusters.userId, set: { network: cfg.chain.network, clusterId: id, txHash: hash, status: "pending" } });
    try {
      await serverClient(cfg).sendTransaction(signed);
    } catch (e) {
      const s = await txStatus(cfg, hash);
      if (s === "committed" || s === "pending") return; // taken despite the error
      await db.update(keepsakeClusters).set({ status: "failed" }).where(and(eq(keepsakeClusters.userId, creatorUserId), eq(keepsakeClusters.txHash, hash)));
      throw chainRefusal(e);
    }
  });
  return null;
}

// ---- What can be kept ----

type ReceiptRow = { slug: string; requestId: string; summary: { amount: string; fee: string; paidAt: string; purpose?: string } };

async function receiptBySlug(slug: string): Promise<(ReceiptRow & { req: typeof paymentRequests.$inferSelect }) | null> {
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(slug)) return null;
  const [r] = await db.select({ slug: receipts.publicSlug, requestId: receipts.paymentRequestId, summary: receipts.summary }).from(receipts).where(eq(receipts.publicSlug, slug));
  if (!r) return null;
  const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, r.requestId));
  return req ? { ...(r as ReceiptRow), req } : null;
}

/** Does a keepsake locking `lock` shannons stay in proportion to what this payment cost (ADR-174)? */
async function proportionate(req: typeof paymentRequests.$inferSelect, lock: bigint): Promise<boolean> {
  const asset = assetOf(req.assetId);
  const rates = asset === "ckb" ? null : await currentRates().catch(() => null);
  const paid = paidInShannons(req.assetAmount + req.platformFee, asset, { usdPerCkb: rates?.perCkb.usd ?? null, usdPerBtc: rates?.perBtc?.usd ?? null });
  return keepsakeProportionate(lock, paid);
}

/** Which kind of keepsake a paid request can become, or null: never a tip or anything else. */
async function keepsakeKindOf(req: typeof paymentRequests.$inferSelect): Promise<KeepsakeKind | null> {
  if (!req.blockId) return null;
  if (req.purpose === "unlock") return "unlock";
  if (req.purpose === "membership") return "membership";
  if (req.purpose === "shop_item") {
    const [b] = await db.select({ config: blocks.config }).from(blocks).where(eq(blocks.id, req.blockId));
    return shopConfigFromJson(b?.config)?.stock !== null && shopConfigFromJson(b?.config) ? "edition" : null;
  }
  return null;
}

/** The month a membership payment bought: its paid payments replayed in order, as the club applies them. */
async function membershipUntil(req: typeof paymentRequests.$inferSelect): Promise<Date> {
  const rows = await db.select({ id: paymentRequests.id, summary: receipts.summary }).from(paymentRequests)
    .innerJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .where(and(eq(paymentRequests.payerUserId, req.payerUserId as string), eq(paymentRequests.blockId, req.blockId as string), eq(paymentRequests.purpose, "membership"), eq(paymentRequests.status, "paid")))
    .orderBy(asc(paymentRequests.createdAt));
  let end: number | null = null;
  for (const r of rows) {
    end = nextPeriodEnd(end, new Date((r.summary as { paidAt: string }).paidAt).getTime());
    if (r.id === req.id) return new Date(end);
  }
  throw new KeepsakeError(409, "This club month isn't paid yet, so it can't be kept on chain.");
}

/** A limited edition's numbers: this order's place among the paid orders, of the edition's size. */
async function editionOf(req: typeof paymentRequests.$inferSelect): Promise<{ first: number; of: number; quantity: number }> {
  const [b] = await db.select({ config: blocks.config }).from(blocks).where(eq(blocks.id, req.blockId as string));
  const of = shopConfigFromJson(b?.config)?.stock ?? null;
  const rows = await db.select({ id: shopOrders.paymentRequestId, quantity: shopOrders.quantity }).from(shopOrders)
    .innerJoin(paymentRequests, eq(paymentRequests.id, shopOrders.paymentRequestId))
    .where(and(eq(shopOrders.blockId, req.blockId as string), eq(paymentRequests.status, "paid")))
    .orderBy(asc(paymentRequests.createdAt), asc(paymentRequests.id));
  let before = 0;
  for (const r of rows) {
    if (r.id === req.id) {
      const total = Math.max(of ?? 0, before + r.quantity);
      return { first: before + 1, of: total, quantity: r.quantity };
    }
    before += r.quantity;
  }
  throw new KeepsakeError(409, "This order isn't paid yet, so it can't be kept on chain.");
}

/**
 * The payment's secret, read from the buyer's own pocket record at the hub and checked against the
 * payment hash. Kept (sealed) so whoever holds the keepsake can open the unlock.
 */
async function unlockSecret(req: typeof paymentRequests.$inferSelect): Promise<string> {
  const pocket = req.payerUserId ? await payments.activePocket(req.payerUserId) : null;
  const p = pocket?.tokenCiphertext
    ? ((await gateway.tenant("get_payment", [{ payment_hash: req.paymentHash }], decryptToken(pocket.tokenCiphertext)).catch(() => null)) as { status?: string; payment_preimage?: string } | null)
    : null;
  const secret = p?.status === "Success" ? p.payment_preimage ?? null : null;
  if (!secret || !/^0x[0-9a-f]{64}$/i.test(secret) || ccc.hashCkb(secret.toLowerCase()) !== req.paymentHash) {
    throw new KeepsakeError(409, "Tsunagu couldn't read this payment's proof from your pocket. Open your pocket, then try again.");
  }
  return secret.toLowerCase();
}

// ---- The receipt's keepsake, as anyone with the link sees it ----

export interface KeepsakeView {
  enabled: boolean;
  /** The viewer paid this receipt and may keep it on chain now. */
  canKeep: boolean;
  kind: KeepsakeKind | null;
  /** What a secp256k1 wallet's keepsake locks, in shannons (a JoyID one locks 2 CKB more). */
  estimate: string | null;
  chain: KeepsakeChainConfig | null;
  keepsake: null | {
    id: string; status: "preparing" | "minting" | "live" | "melted" | "failed"; sporeId: string | null; mintTxHash: string | null;
    capacity: string; lastTxHash: string | null; lastAction: string | null; lastTxStatus: string | null;
    /** Who holds it now, read from the chain's indexer: a lock and its address. */
    holder: { args: string; address: string } | null;
  };
}

function itemTitle(kind: KeepsakeKind): string {
  return kind === "unlock" ? "unlock" : kind === "membership" ? "club month" : "limited edition";
}
export { itemTitle as keepsakeItemTitle };

/** Bring a keepsake row up to date with the chain: commits, rejections, melts. */
async function refresh(cfg: ServerConfig, row: typeof keepsakes.$inferSelect): Promise<{ row: typeof keepsakes.$inferSelect; holder: ccc.Script | null; lastTxStatus: string | null }> {
  let current = row;
  if (current.status === "minting" && current.mintTxHash) {
    const s = await txStatus(cfg, current.mintTxHash);
    if (s === "committed") [current] = await db.update(keepsakes).set({ status: "live" }).where(eq(keepsakes.id, current.id)).returning() as [typeof row];
    if (s === "rejected") [current] = await db.update(keepsakes).set({ status: "failed", proxyReservedUntil: null }).where(eq(keepsakes.id, current.id)).returning() as [typeof row];
  }
  const lastTxStatus = current.lastTxHash && current.lastAction !== "mint" ? await txStatus(cfg, current.lastTxHash) : null;
  if (current.status !== "live" || !current.sporeId) return { row: current, holder: null, lastTxStatus };
  const found = await spore.findSpore(serverClient(cfg), current.sporeId, [sporeInfo(cfg.chain)]).catch(() => undefined);
  if (!found) {
    // Gone from the live set once its mint was committed: melted, here or from any other wallet.
    if (current.lastAction !== "melt" || lastTxStatus === "committed" || lastTxStatus === "unknown") {
      [current] = await db.update(keepsakes).set({ status: "melted" }).where(eq(keepsakes.id, current.id)).returning() as [typeof row];
    }
    return { row: current, holder: null, lastTxStatus };
  }
  return { row: current, holder: found.cell.cellOutput.lock, lastTxStatus };
}

export async function keepsakeView(slug: string, viewerId: string | null): Promise<KeepsakeView | null> {
  const r = await receiptBySlug(slug);
  if (!r) return null;
  const cfg = await keepsakeServerConfig();
  const kind = await keepsakeKindOf(r.req);
  const off: KeepsakeView = { enabled: false, canKeep: false, kind, estimate: null, chain: null, keepsake: null };
  if (!cfg || !kind) return off;
  const [row] = await db.select().from(keepsakes).where(eq(keepsakes.paymentRequestId, r.req.id));
  const fresh = row ? await refresh(cfg, row) : null;
  const shown = fresh && !(fresh.row.status === "preparing" || fresh.row.status === "failed") ? fresh : null;
  const client = serverClient(cfg);
  const contentBytes = kind === "unlock" ? 89 : kind === "membership" ? 93 : 99;
  const estimate = keepsakeCapacity(20, contentBytes);
  const viewersPaid = viewerId !== null && viewerId === r.req.payerUserId && r.req.status === "paid";
  return {
    enabled: true, kind, chain: cfg.chain,
    // Offered only where its lock is in proportion to the price (ADR-174).
    canKeep: viewersPaid && !shown && await proportionate(r.req, estimate),
    estimate: estimate.toString(),
    keepsake: shown ? {
      id: shown.row.id, status: shown.row.status as NonNullable<KeepsakeView["keepsake"]>["status"], sporeId: shown.row.sporeId, mintTxHash: shown.row.mintTxHash,
      capacity: shown.row.capacity.toString(), lastTxHash: shown.row.lastTxHash, lastAction: shown.row.lastAction, lastTxStatus: shown.lastTxStatus,
      holder: shown.holder ? { args: shown.holder.args, address: ccc.Address.fromScript(shown.holder, client).toString() } : null,
    } : null,
  };
}

// ---- Minting ----

export interface MintPlan {
  keepsakeId: string; contentType: string; content: string; clusterId: string; proxyOutPoint: string;
  issuerLock: { codeHash: string; hashType: string; args: string }; capacity: string; reservedUntil: string; chain: KeepsakeChainConfig;
}

async function ownedPaidReceipt(slug: string, userId: string) {
  const r = await receiptBySlug(slug);
  if (!r) throw new KeepsakeError(404, "No such receipt.");
  const kind = await keepsakeKindOf(r.req);
  if (!kind) throw new KeepsakeError(400, "Only unlocks, club months and limited editions can be kept on chain.");
  if (r.req.payerUserId !== userId) throw new KeepsakeError(403, "Only the person who paid can keep this receipt on chain.");
  const status = (await payments.reconcile(r.req.id).catch(() => null)) ?? r.req.status;
  if (status !== "paid") throw new KeepsakeError(409, "This payment isn't paid, so it can't be kept on chain.");
  return { ...r, kind };
}

/**
 * Step one of a mint: check the receipt is the viewer's, paid and not yet kept; make sure the
 * creator's cluster exists; build the receipt's content; set a proxy cell aside. Null means the
 * cluster or pool is still on its way: ask again in a few seconds.
 */
export async function prepareMint(slug: string, userId: string, buyerLockLike: unknown): Promise<MintPlan | null> {
  const cfg = await required();
  let buyerLock: ccc.Script;
  try { buyerLock = ccc.Script.from(buyerLockLike as ccc.ScriptLike); } catch { throw new KeepsakeError(400, "That wallet address isn't a CKB lock."); }
  if (ccc.bytesFrom(buyerLock.args).length > 64) throw new KeepsakeError(400, "That wallet's lock is too large to keep a receipt under.");
  const r = await ownedPaidReceipt(slug, userId);
  // Refused before anything touches the chain (the creator's collection included) when even the
  // smallest keepsake would lock more than the purchase cost; checked again below at its exact size.
  if (!(await proportionate(r.req, keepsakeCapacity(ccc.bytesFrom(buyerLock.args).length, 89)))) {
    throw new KeepsakeError(400, "This keepsake would lock more CKB than the purchase cost, so it isn't offered for it.");
  }
  const [existing] = await db.select().from(keepsakes).where(eq(keepsakes.paymentRequestId, r.req.id));
  if (existing && existing.status !== "preparing" && existing.status !== "failed") {
    const fresh = await refresh(cfg, existing);
    if (fresh.row.status !== "failed") throw new KeepsakeError(409, "This receipt is already kept on chain.");
  }
  const clusterId = await ensureCluster(cfg, r.req.payeeUserId);
  if (!clusterId) return null;

  const [block] = await db.select({ title: blocks.title, config: blocks.config }).from(blocks).where(eq(blocks.id, r.req.blockId as string));
  const validUntil = r.kind === "membership" ? await membershipUntil(r.req) : undefined;
  const edition = r.kind === "edition" ? await editionOf(r.req) : undefined;
  const descriptor = keepsakeItemDescriptor({
    kind: r.kind, blockId: r.req.blockId as string, title: block?.title ?? "",
    assetId: r.kind === "unlock" ? unlockConfigFromJson(block?.config)?.assetId ?? null : null, ...(validUntil ? { validUntil } : {}), ...(edition ? { edition } : {}),
  });
  const content = encodeKeepsakeContent({
    kind: r.kind, paidAt: new Date(r.summary.paidAt), asset: assetOf(r.req.assetId),
    amount: BigInt(r.summary.amount) + BigInt(r.summary.fee), paymentHash: r.req.paymentHash, itemHash: await sha256Hex(descriptor), slug: r.slug,
    ...(validUntil ? { validUntil } : {}), ...(edition ? { edition } : {}),
  });
  const secretCiphertext = r.kind === "unlock" ? encryptToken(await unlockSecret(r.req)) : null;
  const capacity = keepsakeCapacity(ccc.bytesFrom(buyerLock.args).length, content.length);
  if (!(await proportionate(r.req, capacity))) throw new KeepsakeError(400, "This keepsake would lock more CKB than the purchase cost, so it isn't offered for it.");

  const reservedUntil = new Date(Date.now() + RESERVE_MS);
  const reserved = await reserveProxy(cfg, async (proxy) => {
    const values = {
      paymentRequestId: r.req.id, ownerUserId: userId, creatorUserId: r.req.payeeUserId, kind: r.kind, network: cfg.chain.network, status: "preparing",
      content: ccc.hexFrom(content), itemDescriptor: descriptor, capacity, buyerLock: scriptJson(buyerLock), proxyOutPoint: proxy, proxyReservedUntil: reservedUntil,
      sporeId: null, mintTxHash: null, secretCiphertext, validUntil: validUntil ?? null,
    };
    // Only a row still being prepared (or one whose mint failed) is replaced: never a sent mint.
    const [kept] = await db.insert(keepsakes).values(values).onConflictDoUpdate({
      target: keepsakes.paymentRequestId, set: values, where: inArray(keepsakes.status, ["preparing", "failed"]),
    }).returning({ id: keepsakes.id });
    return { row: kept, proxy };
  });
  if (!reserved) return null;
  const { row, proxy } = reserved;
  if (!row) throw new KeepsakeError(409, "This receipt is already being kept on chain.");
  return {
    keepsakeId: row.id, contentType: KEEPSAKE_CONTENT_TYPE, content: ccc.hexFrom(content), clusterId, proxyOutPoint: proxy,
    issuerLock: scriptJson(await issuerLock(cfg)), capacity: capacity.toString(), reservedUntil: reservedUntil.toISOString(), chain: cfg.chain,
  };
}

/** A transaction as the browser sent it (CCC's JSON, numbers as hex). */
function txFrom(raw: unknown): ccc.Transaction {
  try {
    const parsed = ccc.Transaction.from(raw as ccc.TransactionLike);
    // Only the out points are taken from the browser: what each input holds is read from the chain.
    const tx = ccc.Transaction.from({ ...parsed, inputs: parsed.inputs.map((i) => ({ previousOutput: i.previousOutput, since: i.since })) });
    if (tx.inputs.length === 0 || tx.inputs.length > 64 || tx.outputs.length > 16 || tx.outputs.length !== tx.outputsData.length) throw new Error("shape");
    return tx;
  } catch {
    throw new KeepsakeError(400, "That isn't a transaction Tsunagu can read.");
  }
}

function chainRefusal(e: unknown): KeepsakeError {
  const text = String((e as Error)?.message ?? e);
  log.error("keepsake_send_refused", { error: text.slice(0, 500) });
  if (/Resolve|Dead|Unknown\(OutPoint|double spend|Duplicated|RBF/i.test(text)) return new KeepsakeError(409, "Something it spends was just used. Nothing was taken; try again.");
  return new KeepsakeError(400, "The chain didn't accept it, so nothing was taken. Try again.");
}

/**
 * Step two: the buyer's wallet built and signed the mint. Every promise is checked again, then the
 * issuer co-signs for the creator's cluster and Tsunagu sends it.
 */
export async function finishMint(slug: string, userId: string, rawTx: unknown): Promise<{ keepsakeId: string; sporeId: string; txHash: string }> {
  const cfg = await required();
  const r = await ownedPaidReceipt(slug, userId);
  const [row] = await db.select().from(keepsakes).where(eq(keepsakes.paymentRequestId, r.req.id));
  if (!row || row.ownerUserId !== userId) throw new KeepsakeError(409, "Start again: tap Keep it on chain.");
  if (row.status !== "preparing") throw new KeepsakeError(409, "This receipt is already kept on chain.");
  if (!row.proxyOutPoint || !row.proxyReservedUntil || row.proxyReservedUntil.getTime() <= Date.now()) throw new KeepsakeError(409, "That took too long, so nothing was sent. Start again.");
  const [cluster] = await db.select().from(keepsakeClusters).where(eq(keepsakeClusters.userId, r.req.payeeUserId));
  if (cluster?.status !== "live") throw new KeepsakeError(409, "Start again: tap Keep it on chain.");
  const tx = txFrom(rawTx);
  const client = serverClient(cfg);
  const buyerLock = ccc.Script.from(row.buyerLock as ccc.ScriptLike);
  let sporeId: string;
  try {
    ({ sporeId } = await checkMintTx(tx, {
      proxyOutPoint: row.proxyOutPoint, issuerLock: await issuerLock(cfg), buyerLock, spore: cfg.chain.spore, cluster: cfg.chain.cluster,
      sporeData: ccc.hexFrom(packRawSporeData({ contentType: KEEPSAKE_CONTENT_TYPE, content: row.content, clusterId: cluster.clusterId })),
      capacity: row.capacity,
    }, (o) => client.getCellLive(o, true, true)));
  } catch (e) {
    if (e instanceof KeepsakeTxError) throw new KeepsakeError(400, `Tsunagu didn't sign it: ${e.message}`);
    throw e;
  }
  // The mint's hash is known before it is sent (witnesses don't change it) and is stored with the
  // claim (audit 05, P2-6): a crash or a timed-out send still leaves a row the chain can settle.
  const signed = await issuerOf(cfg).signOnlyTransaction(tx);
  const expected = signed.hash();
  const [claimed] = await db.update(keepsakes).set({ status: "minting", sporeId, mintTxHash: expected, lastTxHash: expected, lastAction: "mint" })
    .where(and(eq(keepsakes.id, row.id), eq(keepsakes.status, "preparing"), eq(keepsakes.proxyOutPoint, row.proxyOutPoint))).returning({ id: keepsakes.id });
  if (!claimed) throw new KeepsakeError(409, "This receipt is already being kept on chain.");
  let hash: string;
  try {
    hash = await client.sendTransaction(signed);
  } catch (e) {
    // Sent anyway (the answer was lost)? Then it stays minting and refresh() follows the chain.
    // Only a send the chain never took is undone.
    const s = await txStatus(cfg, expected);
    if (s !== "committed" && s !== "pending") {
      await db.update(keepsakes).set({ status: "preparing", sporeId: null, mintTxHash: null, lastTxHash: null, lastAction: null })
        .where(and(eq(keepsakes.id, row.id), eq(keepsakes.status, "minting")));
      throw chainRefusal(e);
    }
    hash = expected;
  }
  if (hash !== expected) {
    log.error("keepsake_hash_mismatch", { keepsakeId: row.id, expected, sent: hash });
    await db.update(keepsakes).set({ mintTxHash: hash, lastTxHash: hash }).where(eq(keepsakes.id, row.id));
  }
  await db.insert(keepsakeEvents).values({ keepsakeId: row.id, action: "mint", txHash: hash, holderArgs: buyerLock.args, userId });
  return { keepsakeId: row.id, sporeId, txHash: hash };
}

// ---- Holders ----

async function liveKeepsake(cfg: ServerConfig, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new KeepsakeError(404, "No such keepsake.");
  const [row] = await db.select().from(keepsakes).where(eq(keepsakes.id, id));
  if (!row) throw new KeepsakeError(404, "No such keepsake.");
  const fresh = await refresh(cfg, row);
  if (fresh.row.status === "melted") throw new KeepsakeError(410, "This keepsake was melted, so nobody holds it any more.");
  if (fresh.row.status !== "live" || !fresh.row.sporeId) throw new KeepsakeError(409, "This keepsake isn't on chain yet. Try again in a moment.");
  const found = await spore.findSpore(serverClient(cfg), fresh.row.sporeId, [sporeInfo(cfg.chain)]);
  if (!found) throw new KeepsakeError(409, "The chain doesn't show this keepsake right now. Try again in a moment.");
  return { row: fresh.row, cell: found.cell };
}

/** A one-time challenge for whoever says they hold a keepsake to sign with that wallet. */
export async function holderChallenge(id: string): Promise<{ message: string; expiresAt: string }> {
  const cfg = await required();
  const { row } = await liveKeepsake(cfg, id);
  await db.delete(keepsakeChallenges).where(lt(keepsakeChallenges.expiresAt, new Date(Date.now() - 24 * 3_600_000)));
  const nonce = randomBytes(18).toString("base64url");
  const expiresAt = new Date(Date.now() + KEEPSAKE_CHALLENGE_TTL_MS);
  const message = keepsakeChallengeMessage({ keepsakeId: row.id, sporeId: row.sporeId as string, nonce, expiresAt });
  await db.insert(keepsakeChallenges).values({ keepsakeId: row.id, nonce, message, expiresAt });
  return { message, expiresAt: expiresAt.toISOString() };
}

const GRANT_TTL_MS = 10 * 60_000;
function grantKey(): Buffer {
  return createHash("sha256").update(`tsunagu-keepsake-grant/v1:${process.env.TOKEN_KEY ?? ""}`).digest();
}
function grantMac(keepsakeId: string, assetId: string, exp: number): string {
  return createHmac("sha256", grantKey()).update(`${keepsakeId}|${assetId}|${exp}`).digest("base64url");
}
/** Whether a holder's grant lets this request fetch this unlock file (ciphertext only). */
export async function grantAllows(header: string | null, assetId: string): Promise<boolean> {
  const m = header ? /^v1\.([0-9a-f-]{36})\.(\d{10,14})\.([A-Za-z0-9_-]{43})$/.exec(header) : null;
  if (!m) return false;
  const [, keepsakeId, expText, mac] = m as unknown as [string, string, string, string];
  const exp = Number(expText);
  if (exp <= Date.now()) return false;
  const want = Buffer.from(grantMac(keepsakeId, assetId, exp));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got);
}

export type HolderAccess =
  | { kind: "not-held"; reason: string }
  | { kind: "unlock"; holder: string; assetId: string; paymentHash: string; secret: string; wrap: string; mime: string; fileName: string; grant: string }
  | { kind: "membership"; holder: string; club: string; creator: string; perks: string[]; validUntil: string }
  | { kind: "edition"; holder: string; item: string; edition: { first: number; of: number; quantity: number } | null };

/**
 * Check a signed challenge and, if the signer's wallet holds the keepsake right now (the indexer's
 * live Spore lock), give what it opens. The challenge is spent on the first try, right or wrong.
 */
export async function openAsHolder(id: string, userId: string, body: { message?: unknown; signature?: unknown; address?: unknown }): Promise<HolderAccess> {
  const cfg = await required();
  const client = serverClient(cfg);
  const message = typeof body.message === "string" ? body.message.slice(0, 1000) : "";
  const nonce = /\nnonce:([A-Za-z0-9_-]{16,64})\n/.exec(message)?.[1] ?? null;
  const [issued] = nonce ? await db.select().from(keepsakeChallenges).where(eq(keepsakeChallenges.nonce, nonce)) : [];
  const [kept] = await db.select({ sporeId: keepsakes.sporeId }).from(keepsakes).where(eq(keepsakes.id, issued?.keepsakeId ?? "00000000-0000-0000-0000-000000000000"));
  const problem = keepsakeChallengeProblem(message, issued && kept?.sporeId ? { keepsakeId: issued.keepsakeId, sporeId: kept.sporeId, message: issued.message, expiresAt: issued.expiresAt, usedAt: issued.usedAt } : null, new Date());
  if (problem || !issued) throw new KeepsakeError(403, problem ?? "Tsunagu didn't ask for this signature. Start again.");
  if (issued.keepsakeId !== id) throw new KeepsakeError(403, "That signature is for another keepsake.");
  const [spent] = await db.update(keepsakeChallenges).set({ usedAt: new Date() })
    .where(and(eq(keepsakeChallenges.id, issued.id), isNull(keepsakeChallenges.usedAt))).returning({ id: keepsakeChallenges.id });
  if (!spent) throw new KeepsakeError(403, "That signature was already used. Start again.");

  const s = body.signature as { signature?: unknown; identity?: unknown; signType?: unknown } | null;
  if (!s || typeof s.signature !== "string" || typeof s.identity !== "string" || typeof s.signType !== "string") throw new KeepsakeError(400, "Sign the request with your wallet.");
  const signature = new ccc.Signature(s.signature, s.identity, s.signType as ccc.SignerSignType);
  const valid = await ccc.Signer.verifyMessage(message, signature).catch(() => false);
  if (!valid) throw new KeepsakeError(403, "That signature doesn't check out.");
  let reported: ccc.Script | null = null;
  if (typeof body.address === "string" && body.address.length < 300) reported = (await ccc.Address.fromString(body.address, client).catch(() => null))?.script ?? null;
  const derived = await lockFromSignature(client, signature, reported);
  if ("problem" in derived) throw new KeepsakeError(403, derived.problem);

  const { row, cell } = await liveKeepsake(cfg, id);
  if (!cell.cellOutput.lock.eq(derived.lock)) {
    await db.insert(keepsakeEvents).values({ keepsakeId: row.id, action: "refused", holderArgs: derived.lock.args, userId });
    // A real answer, not an error: the proof checked out and the chain says someone else holds it.
    return { kind: "not-held", reason: "This wallet doesn't hold the keepsake, so it can't open it." };
  }
  await db.insert(keepsakeEvents).values({ keepsakeId: row.id, action: "open", holderArgs: derived.lock.args, userId });
  const holder = ccc.Address.fromScript(derived.lock, client).toString();
  const [req] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, row.paymentRequestId));
  const [block] = req?.blockId ? await db.select().from(blocks).where(eq(blocks.id, req.blockId)) : [];
  if (!req) throw new KeepsakeError(404, "This keepsake's purchase is gone.");
  if (row.kind === "unlock") return unlockAccess(row, req, block, holder);
  if (row.kind === "membership") {
    const [creator] = await db.select({ name: users.displayName, handle: users.handle }).from(users).where(eq(users.id, row.creatorUserId));
    const listed = (block?.config as { perks?: unknown } | undefined)?.perks;
    const perks = Array.isArray(listed) ? listed.filter((p): p is string => typeof p === "string") : [];
    return { kind: "membership", holder, club: block?.title ?? "Club", creator: creator?.name || creator?.handle || "", perks, validUntil: (row.validUntil ?? new Date()).toISOString() };
  }
  const decoded = /edition:(\d+)\+(\d+)\/(\d+)$/.exec(row.itemDescriptor);
  return { kind: "edition", holder, item: block?.title ?? "", edition: decoded ? { first: Number(decoded[1]), quantity: Number(decoded[2]), of: Number(decoded[3]) } : null };
}

async function unlockAccess(row: typeof keepsakes.$inferSelect, req: typeof paymentRequests.$inferSelect, block: typeof blocks.$inferSelect | undefined, holder: string): Promise<HolderAccess> {
  const config = unlockConfigFromJson(block?.config);
  if (!config?.assetId || !row.secretCiphertext) throw new KeepsakeError(404, "This unlock has no file to open any more.");
  const [slot] = await db.select({ wrapped: hashPool.wrappedKeys }).from(hashPool).where(and(eq(hashPool.paymentHash, req.paymentHash), eq(hashPool.userId, req.payeeUserId)));
  const wrap = (slot?.wrapped as Record<string, string> | null)?.[config.assetId];
  if (!wrap) throw new KeepsakeError(500, "This unlock's key is missing.");
  const [asset] = await db.select({ mime: mediaAssets.mime, fileName: mediaAssets.fileName }).from(mediaAssets).where(eq(mediaAssets.id, config.assetId));
  const exp = Date.now() + GRANT_TTL_MS;
  return {
    kind: "unlock", holder, assetId: config.assetId, paymentHash: req.paymentHash, secret: decryptToken(row.secretCiphertext), wrap,
    mime: asset?.mime ?? "application/octet-stream", fileName: asset?.fileName ?? "file", grant: `v1.${row.id}.${exp}.${grantMac(row.id, config.assetId, exp)}`,
  };
}

/**
 * Relay a holder's own signed gift or melt. Tsunagu adds nothing and signs nothing: it checks the
 * transaction does only that to this live keepsake, then sends it and notes it on the receipt.
 */
export async function relayHolderTx(id: string, userId: string, action: unknown, rawTx: unknown): Promise<{ txHash: string }> {
  if (action !== "gift" && action !== "melt") throw new KeepsakeError(400, "Say whether this is a gift or a melt.");
  const cfg = await required();
  const { row, cell } = await liveKeepsake(cfg, id);
  if (row.lastTxHash && row.lastAction !== "mint" && (await txStatus(cfg, row.lastTxHash)) === "pending") {
    throw new KeepsakeError(409, "Its last move is still on its way. Try again once it lands.");
  }
  const tx = txFrom(rawTx);
  const client = serverClient(cfg);
  let to: ccc.Script | null;
  try {
    ({ to } = await checkHolderTx(tx, action, cell, (o) => client.getCellLive(o, true, true)));
  } catch (e) {
    if (e instanceof KeepsakeTxError) throw new KeepsakeError(400, `Tsunagu didn't send it: ${e.message}`);
    throw e;
  }
  let hash: string;
  try { hash = await client.sendTransaction(tx); } catch (e) { throw chainRefusal(e); }
  await db.update(keepsakes).set({ lastTxHash: hash, lastAction: action }).where(eq(keepsakes.id, row.id));
  await db.insert(keepsakeEvents).values({ keepsakeId: row.id, action, txHash: hash, holderArgs: to?.args ?? cell.cellOutput.lock.args, userId });
  return { txHash: hash };
}

// ---- Dev chain test wallets ----

/**
 * Dev chain only: each person's own test wallet for keepsakes, derived from the dev funder key and
 * their id, and topped up to spend. Two accounts get two wallets, so a gift really moves between them.
 */
export async function devKeepsakeWallet(userId: string): Promise<{ key: string } | null> {
  const cfg = await keepsakeServerConfig();
  const funderKey = process.env.DEV_KEEPSAKE_FUNDER_KEY?.trim();
  if (!cfg || cfg.chain.network !== "dev" || !gateway.dev || !funderKey) return null;
  const key = ccc.hashCkb(ccc.bytesConcat(ccc.bytesFrom(`tsunagu-dev-keepsake-wallet:${userId}`, "utf8"), ccc.bytesFrom(funderKey.startsWith("0x") ? funderKey : `0x${funderKey}`)));
  const lock = (await new ccc.SignerCkbPrivateKey(serverClient(cfg), key).getRecommendedAddressObj()).script;
  const sent = await withIssuerLock(() => devFund(cfg, lock, 600n * 100_000_000n, 1_000n * 100_000_000n));
  if (sent) await waitCommitted(cfg, sent, 90_000);
  return { key };
}
