/**
 * What the pocket trusts about each network, pinned in the bundle and never taken from Tsunagu's
 * server: Fiber's channel scripts, the invoice currency, the epoch length, the sighash dep group,
 * and an independent CKB RPC that the pocket cross-checks Tsunagu's chain proxy against.
 *
 * Testnet and mainnet values are Fiber v0.11.0-rc2's own `config/{testnet,mainnet}/config.yml`
 * (fiber-scripts deployments). The type-id args are checked against each lock's code hash in
 * test/network.test.ts, and the ckb_auth data hash was read from both chains on 11 Dec 2026
 * (150,904 bytes, the same binary on both). The dev chain has no pinned scripts: its contracts are
 * in genesis and checked byte for byte against the app's copies (configureChain).
 */

/** A network the pocket can run on. */
export type PocketChain = "dev" | "testnet" | "mainnet";

/** Fiber's invoice currency per network (fiber-types `invoice.rs` Currency). */
export type FiberCurrency = "Fibd" | "Fibt" | "Fibb";

export interface ScriptPin { readonly codeHash: string; readonly hashType: "type"; readonly args: "0x" }
export interface Deployment {
  readonly fundingLock: ScriptPin;
  readonly commitmentLock: ScriptPin;
  /** Type-id args of the cells that carry each lock (Fiber's config names them by type id). */
  readonly fundingLockTypeIdArgs: string;
  readonly commitmentLockTypeIdArgs: string;
  /** ckb_auth, pinned by out point and code (data) hash. */
  readonly auth: { readonly tx_hash: string; readonly index: number; readonly data_hash: string };
  /** The secp256k1 sighash dep group (the fee reserve's lock). */
  readonly sighashDepGroup: string;
  /** A public CKB RPC run by neither Tsunagu nor the hub's operator, answering browsers (CORS). */
  readonly independentCkbRpc: string;
  readonly explorer: string;
}

export interface NetworkProfile {
  readonly chain: PocketChain;
  readonly currency: FiberCurrency;
  /** Length of one epoch, for the safety wait a force close starts (commitment delay). */
  readonly epochDurationMs: number;
  /** Null on the dev chain: its contracts come from genesis. */
  readonly deployment: Deployment | null;
}

const AUTH_DATA_HASH = "0x24cbc0576afd0bb1e73871363d4724d5a09f428c16090a0f2cb71de6a4221372";
/** CKB targets four-hour epochs on testnet and mainnet alike. */
const FOUR_HOURS_MS = 4 * 3600 * 1000;

export const NETWORKS: Readonly<Record<PocketChain, NetworkProfile>> = {
  dev: { chain: "dev", currency: "Fibd", epochDurationMs: 2000, deployment: null },
  testnet: {
    chain: "testnet",
    currency: "Fibt",
    epochDurationMs: FOUR_HOURS_MS,
    deployment: {
      fundingLock: { codeHash: "0x6c67887fe201ee0c7853f1682c0b77c0e6214044c156c7558269390a8afa6d7c", hashType: "type", args: "0x" },
      commitmentLock: { codeHash: "0x740dee83f87c6f309824d8fd3fbdd3c8380ee6fc9acc90b1a748438afcdf81d8", hashType: "type", args: "0x" },
      fundingLockTypeIdArgs: "0x3cb7c0304fe53f75bb5727e2484d0beae4bd99d979813c6fc97c3cca569f10f6",
      commitmentLockTypeIdArgs: "0xf7e458887495cf70dd30d1543cad47dc1dfe9d874177bf19291e4db478d5751b",
      auth: { tx_hash: "0x12c569a258dd9c5bd99f632bb8314b1263b90921ba31496467580d6b79dd14a7", index: 0, data_hash: AUTH_DATA_HASH },
      sighashDepGroup: "0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37",
      independentCkbRpc: "https://testnet.ckb.dev/rpc",
      explorer: "https://testnet.explorer.nervos.org",
    },
  },
  mainnet: {
    chain: "mainnet",
    currency: "Fibb",
    epochDurationMs: FOUR_HOURS_MS,
    deployment: {
      fundingLock: { codeHash: "0xe45b1f8f21bff23137035a3ab751d75b36a981deec3e7820194b9c042967f4f1", hashType: "type", args: "0x" },
      commitmentLock: { codeHash: "0x2d45c4d3ed3e942f1945386ee82a5d1b7e4bb16d7fe1ab015421174ab747406c", hashType: "type", args: "0x" },
      fundingLockTypeIdArgs: "0x64818d82a372312fb007c480391e1b9759d21b2c7f7959b9c177d72cdc243394",
      commitmentLockTypeIdArgs: "0xdb16e6dcb17f670e5fb7c556d81e522ec5edb069ad2fa3e898e7ccea6c26a39f",
      auth: { tx_hash: "0x95006eee7b4c0c8ad66e0514c88ed0ae43fc8db27793427de86a348ec720b9d6", index: 0, data_hash: AUTH_DATA_HASH },
      sighashDepGroup: "0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c",
      independentCkbRpc: "https://mainnet.ckb.dev/rpc",
      explorer: "https://explorer.nervos.org",
    },
  },
};

/** The profile for `chain`; an unknown name is refused rather than defaulting to another network. */
export function networkProfile(chain: PocketChain | undefined): NetworkProfile {
  const profile = NETWORKS[chain ?? "dev"];
  if (!profile) throw new Error(`Unknown network: ${String(chain)}`);
  return profile;
}

/** A transaction on the network's explorer, or null on the dev chain. */
export function explorerTxUrl(chain: PocketChain | undefined, txHash: string): string | null {
  const d = networkProfile(chain).deployment;
  return d ? `${d.explorer}/transaction/${txHash}` : null;
}

const TYPE_ID_CODE_HASH = "0x00000000000000000000000000000000000000000000000000545950455f4944";

/** The live cell of a type-id contract, so its out point can be pinned (and verified in WASM). */
async function typeIdCell(ckb: (method: string, params: unknown[]) => Promise<unknown>, args: string): Promise<{ tx_hash: string; index: number }> {
  const res = (await ckb("get_cells", [{ script: { code_hash: TYPE_ID_CODE_HASH, hash_type: "type", args }, script_type: "type" }, "asc", "0x2"])) as { objects: Array<{ out_point: { tx_hash: string; index: string } }> };
  const only = res.objects.length === 1 ? res.objects[0] : undefined;
  if (!only) throw new Error("The network's channel contract couldn't be found; try again later.");
  return { tx_hash: only.out_point.tx_hash, index: Number(only.out_point.index) };
}

/**
 * Funding and settlement dep lists for the WASM's `configureDeployed`, on a deployed network. The
 * settlement list ends with the sighash dep group, which the fee reserve's lock needs when the
 * reserve pays a settlement. Each cell is then verified live in WASM against its pinned hash.
 */
export async function deployedDeps(chain: PocketChain, ckb: (method: string, params: unknown[]) => Promise<unknown>): Promise<{ funding: unknown[]; settlement: unknown[] }> {
  const d = networkProfile(chain).deployment;
  if (!d) throw new Error("The dev chain's contracts come from genesis, not a deployment");
  const [funding, commitment] = await Promise.all([typeIdCell(ckb, d.fundingLockTypeIdArgs), typeIdCell(ckb, d.commitmentLockTypeIdArgs)]);
  const auth = { ...d.auth, dep_type: 0 };
  const sighash = { tx_hash: d.sighashDepGroup, index: 0, dep_type: 1 };
  return {
    funding: [{ ...funding, dep_type: 0, type_hash: d.fundingLock.codeHash }, auth],
    settlement: [{ ...commitment, dep_type: 0, type_hash: d.commitmentLock.codeHash }, auth, sighash],
  };
}
