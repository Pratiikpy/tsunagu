import { ccc } from "@ckb-ccc/core";
import { TESTNET_SCRIPTS } from "@ckb-ccc/core/advanced";
import { spore, type SporeScriptInfoLike } from "@ckb-ccc/spore";

/**
 * Keepsakes on chain (PLAN 10.4): what the server and the browser share. The chain client for this
 * network, the Spore and Cluster scripts, how a wallet's signature names its lock, and the checks
 * the server makes on every transaction it co-signs or relays. No secrets live here.
 */

export type KeepsakeNetwork = "dev" | "testnet" | "mainnet";

export interface ChainCellDep { txHash: string; index: number; depType: "code" | "depGroup" }
export interface ChainScriptInfo { codeHash: string; hashType: "type" | "data" | "data1" | "data2"; cellDeps: ChainCellDep[] }

/** Everything a browser needs to build keepsake transactions on this network. */
export interface KeepsakeChainConfig {
  network: KeepsakeNetwork;
  spore: ChainScriptInfo;
  cluster: ChainScriptInfo;
  /** Dev chain only: its own secp256k1 dep group (genesis), which no public table knows. */
  devSecpDepGroup?: { txHash: string; index: number };
}

export const SECP256K1_CODE_HASH = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
/** Data on each issuer proxy cell, so the issuer's other spending never picks one up by accident. */
export const PROXY_CELL_DATA = "0x00";
/** The most a keepsake transaction may pay in fees. A normal one pays a few thousand shannons. */
export const KEEPSAKE_MAX_FEE = 1_000_000n;
/** The fee a gift may take from the keepsake's own margin when the giver has no other CKB. */
export const KEEPSAKE_MARGIN_FEE = 100_000n;

export function sporeInfo(cfg: KeepsakeChainConfig): SporeScriptInfoLike {
  return toInfo(cfg.spore);
}
export function clusterInfo(cfg: KeepsakeChainConfig): SporeScriptInfoLike {
  return toInfo(cfg.cluster);
}
function toInfo(s: ChainScriptInfo): SporeScriptInfoLike {
  return {
    codeHash: s.codeHash as ccc.Hex, hashType: s.hashType,
    cellDeps: s.cellDeps.map((d) => ({ cellDep: { outPoint: { txHash: d.txHash, index: d.index }, depType: d.depType } })),
    cobuild: true,
  };
}

/** CCC's own Spore v2 and Cluster v2 deployments for a public network. */
export function publicScripts(network: "testnet" | "mainnet"): { spore: ChainScriptInfo; cluster: ChainScriptInfo } {
  const client = network === "mainnet" ? ccc.ClientPublicMainnet.open({ urls: ["http://127.0.0.1:1"] }).value : ccc.ClientPublicTestnet.open({ urls: ["http://127.0.0.1:1"] }).value;
  const plain = (i: ReturnType<typeof spore.getSporeScriptInfo>): ChainScriptInfo => ({
    codeHash: i.codeHash, hashType: i.hashType as ChainScriptInfo["hashType"],
    cellDeps: i.cellDeps.map((d) => ({ txHash: d.cellDep.outPoint.txHash, index: Number(d.cellDep.outPoint.index), depType: d.cellDep.depType as ChainCellDep["depType"] })),
  });
  return { spore: plain(spore.getSporeScriptInfo(client)), cluster: plain(spore.getClusterScriptInfo(client)) };
}

/**
 * A chain client on this network at `url` (the CKB node on the server, Tsunagu's read-only relay in
 * a browser). The dev chain reuses testnet's tables, as its Spore binaries are testnet's (FINDINGS),
 * with its own secp256k1 dep group; there are no fallbacks to public nodes.
 */
export function chainClient(cfg: KeepsakeChainConfig, url: string): ccc.Client {
  if (cfg.network === "mainnet") return ccc.ClientPublicMainnet.open({ urls: [url] }).value;
  const base = ccc.ClientPublicTestnet.open({ urls: [url] }).value;
  if (cfg.network === "testnet" || !cfg.devSecpDepGroup) return base;
  const scripts = {
    ...TESTNET_SCRIPTS,
    [ccc.KnownScript.Secp256k1Blake160]: {
      codeHash: SECP256K1_CODE_HASH, hashType: "type" as const,
      cellDeps: [{ cellDep: { outPoint: { txHash: cfg.devSecpDepGroup.txHash, index: cfg.devSecpDepGroup.index }, depType: "depGroup" as const } }],
    },
  };
  return ccc.ClientPublicTestnet.open({ urls: [url], scripts }).value;
}

const EXPLORER: Record<KeepsakeNetwork, string | null> = {
  dev: null,
  testnet: "https://testnet.explorer.nervos.org",
  mainnet: "https://explorer.nervos.org",
};
export const explorerTx = (network: KeepsakeNetwork, hash: string): string | null => (EXPLORER[network] ? `${EXPLORER[network]}/transaction/${hash}` : null);
export const explorerAddress = (network: KeepsakeNetwork, address: string): string | null => (EXPLORER[network] ? `${EXPLORER[network]}/address/${address}` : null);

export const outPointText = (o: { txHash: string; index: ccc.NumLike }): string => `${o.txHash}:${Number(o.index)}`;
export function outPointFrom(text: string): ccc.OutPoint {
  const m = /^(0x[0-9a-f]{64}):(\d{1,4})$/.exec(text);
  if (!m) throw new Error("not an out point");
  return ccc.OutPoint.from({ txHash: m[1] as ccc.Hex, index: Number(m[2]) });
}

export const scriptJson = (s: ccc.ScriptLike): { codeHash: string; hashType: string; args: string } => {
  const x = ccc.Script.from(s);
  return { codeHash: x.codeHash, hashType: x.hashType, args: x.args };
};

/**
 * The lock a wallet signature belongs to, or a reason it can't be trusted. A CKB key signature
 * names its public key, from which its secp256k1 lock follows. A JoyID signature names a passkey
 * public key; its lock is taken as JoyID's main-key lock (0x0001 + blake160 of the key) and must
 * equal the address the wallet reported. Sub keys are refused: their lock follows from the main
 * key, which the signature doesn't carry.
 */
export async function lockFromSignature(client: ccc.Client, signature: ccc.Signature, reported: ccc.Script | null): Promise<{ lock: ccc.Script } | { problem: string }> {
  if (signature.signType === ccc.SignerSignType.CkbSecp256k1) {
    if (!/^0x[0-9a-f]{66}$/.test(signature.identity)) return { problem: "That signature names no key." };
    const secp = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
    return { lock: ccc.Script.from({ codeHash: secp.codeHash, hashType: secp.hashType, args: ccc.hashCkb(signature.identity).slice(0, 42) }) };
  }
  if (signature.signType === ccc.SignerSignType.JoyId) {
    let id: { publicKey?: unknown; keyType?: unknown };
    try { id = JSON.parse(signature.identity) as typeof id; } catch { return { problem: "That signature names no key." }; }
    if (id.keyType !== "main_key" || typeof id.publicKey !== "string") return { problem: "Sign with your JoyID account's main passkey." };
    const joy = await client.getKnownScript(ccc.KnownScript.JoyId);
    const pub = id.publicKey.startsWith("0x") ? id.publicKey : `0x${id.publicKey}`;
    const lock = ccc.Script.from({ codeHash: joy.codeHash, hashType: joy.hashType, args: `0x0001${ccc.hashCkb(pub).slice(2, 42)}` });
    if (!reported || !reported.eq(lock)) return { problem: "Your JoyID signature doesn't match your wallet's address." };
    return { lock };
  }
  return { problem: "Sign with a CKB wallet: JoyID, or a CKB key." };
}

type CellReader = (outPoint: ccc.OutPoint) => Promise<ccc.Cell | undefined>;

async function inputCells(tx: ccc.Transaction, read: CellReader): Promise<ccc.Cell[]> {
  const seen = new Set<string>();
  const cells: ccc.Cell[] = [];
  for (const input of tx.inputs) {
    const key = outPointText(input.previousOutput);
    if (seen.has(key)) throw new KeepsakeTxError("It spends one cell twice.");
    seen.add(key);
    const cell = await read(input.previousOutput);
    if (!cell) throw new KeepsakeTxError("It spends something that is already gone. Start again.");
    cells.push(cell);
  }
  return cells;
}

export class KeepsakeTxError extends Error {
  override readonly name = "KeepsakeTxError";
}

const sum = (xs: bigint[]): bigint => xs.reduce((a, b) => a + b, 0n);

function checkFee(inputs: ccc.Cell[], tx: ccc.Transaction): void {
  const fee = sum(inputs.map((c) => c.cellOutput.capacity)) - sum(tx.outputs.map((o) => o.capacity));
  if (fee <= 0n) throw new KeepsakeTxError("It pays no fee.");
  if (fee > KEEPSAKE_MAX_FEE) throw new KeepsakeTxError("Its fee is far higher than it needs to be, so it wasn't sent.");
}

export interface MintExpectation {
  proxyOutPoint: string;
  issuerLock: ccc.Script;
  buyerLock: ccc.Script;
  spore: ChainScriptInfo;
  cluster: ChainScriptInfo;
  /** The packed SporeData the receipt must carry, hex. */
  sporeData: string;
  capacity: bigint;
}

/**
 * The checks before Tsunagu's issuer co-signs a mint. The transaction must spend exactly the
 * reserved proxy cell from the issuer and give it straight back; create exactly one Spore, of the
 * receipt's exact content, under the buyer's lock, locking the stated CKB; never touch the cluster
 * or any typed cell; and pay a sane fee. Returns the new Spore's id.
 */
export async function checkMintTx(tx: ccc.Transaction, x: MintExpectation, read: CellReader): Promise<{ sporeId: string }> {
  const cells = await inputCells(tx, read);
  if (cells.some((c) => c.cellOutput.type)) throw new KeepsakeTxError("It spends a cell it shouldn't.");
  const issuerIns = cells.filter((c) => c.cellOutput.lock.eq(x.issuerLock));
  const proxy = issuerIns.length === 1 ? issuerIns[0] : undefined;
  if (!proxy || outPointText(proxy.outPoint) !== x.proxyOutPoint) throw new KeepsakeTxError("It doesn't use the cell Tsunagu set aside for it.");
  const issuerOuts = tx.outputs.map((o, i) => ({ o, data: tx.outputsData[i] ?? "0x" })).filter(({ o }) => o.lock.eq(x.issuerLock));
  const back = issuerOuts.length === 1 ? issuerOuts[0] : undefined;
  if (!back || back.o.type || back.data !== PROXY_CELL_DATA || back.o.capacity < proxy.cellOutput.capacity) {
    throw new KeepsakeTxError("It doesn't give Tsunagu's cell back as it was.");
  }
  if (tx.outputs.some((o) => o.type && o.type.codeHash === x.cluster.codeHash)) throw new KeepsakeTxError("It moves the creator's cluster.");
  const sporeOuts = tx.outputs.map((o, i) => ({ o, i })).filter(({ o }) => o.type && o.type.codeHash === x.spore.codeHash && o.type.hashType === x.spore.hashType);
  const made = sporeOuts.length === 1 ? sporeOuts[0] : undefined;
  const first = tx.inputs[0];
  if (!made || !first) throw new KeepsakeTxError("It must make exactly one keepsake.");
  const { o, i } = made;
  const id = ccc.hashTypeId(first, i);
  if (o.type?.args !== id) throw new KeepsakeTxError("The keepsake's id is wrong.");
  if (tx.outputsData[i] !== x.sporeData) throw new KeepsakeTxError("The keepsake doesn't carry this receipt.");
  if (!o.lock.eq(x.buyerLock)) throw new KeepsakeTxError("The keepsake doesn't go to your wallet.");
  if (o.capacity !== x.capacity) throw new KeepsakeTxError("It doesn't lock the CKB you were shown.");
  if (tx.outputs.some((out, k) => k !== i && out.type)) throw new KeepsakeTxError("It makes something else besides the keepsake.");
  checkFee(cells, tx);
  return { sporeId: id };
}

/**
 * The checks before Tsunagu relays a holder's gift or melt: it spends this live Spore and only plain
 * cells besides; a gift makes the same Spore, same content and at least the CKB it occupies, under
 * another lock; a melt makes no Spore of that id. Returns the new holder's lock for a gift.
 */
export async function checkHolderTx(tx: ccc.Transaction, action: "gift" | "melt", sporeCell: ccc.Cell, read: CellReader): Promise<{ to: ccc.Script | null }> {
  const cells = await inputCells(tx, read);
  const type = sporeCell.cellOutput.type;
  if (!type) throw new KeepsakeTxError("That isn't a keepsake.");
  const sporeAt = cells.findIndex((c) => outPointText(c.outPoint) === outPointText(sporeCell.outPoint));
  if (sporeAt < 0) throw new KeepsakeTxError("It doesn't spend this keepsake.");
  if (cells.some((c, k) => k !== sporeAt && c.cellOutput.type)) throw new KeepsakeTxError("It spends a cell it shouldn't.");
  const same = tx.outputs.map((o, i) => ({ o, i })).filter(({ o }) => o.type?.eq(type));
  if (tx.outputs.some((o) => o.type && !o.type.eq(type))) throw new KeepsakeTxError("It makes something else besides the keepsake.");
  checkFee(cells, tx);
  if (action === "melt") {
    if (same.length) throw new KeepsakeTxError("A melt must not keep the keepsake.");
    return { to: null };
  }
  const passed = same.length === 1 ? same[0] : undefined;
  if (!passed) throw new KeepsakeTxError("A gift must pass on exactly this keepsake.");
  const { o, i } = passed;
  if (tx.outputsData[i] !== sporeCell.outputData) throw new KeepsakeTxError("A gift must not change the keepsake.");
  if (o.lock.eq(sporeCell.cellOutput.lock)) throw new KeepsakeTxError("That's the wallet that already holds it.");
  const occupied = BigInt(o.occupiedSize + ccc.bytesFrom(tx.outputsData[i] ?? "0x").length) * 100_000_000n;
  // It keeps what it holds: at most a margin-paid fee may come out of it, never the CKB itself.
  if (o.capacity < occupied || o.capacity < sporeCell.cellOutput.capacity - KEEPSAKE_MARGIN_FEE) throw new KeepsakeTxError("The keepsake would hold less CKB than it does now.");
  return { to: o.lock };
}
