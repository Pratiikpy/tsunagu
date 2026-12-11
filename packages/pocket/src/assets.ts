/**
 * Tokens a pocket can hold a channel in, beside its CKB channel (PLAN Phase 9). A token channel
 * holds an xUDT (RUSD on testnet; on the dev chain the XUDT that Fiber's own e2e setup deploys).
 *
 * In a token channel the balance is in token units, and each side also locks some CKB in the
 * channel cell (Fiber's reserve: the cell's occupied capacity plus 1 CKB for the closing fee).
 * Separately, the pocket keeps a small plain-CKB fee reserve under a key derived from its root, so
 * that settlement after a force-close can always be funded, also by the recovery kit on a new phone.
 */

import { networkProfile, type PocketChain } from "./network.js";

export interface Script { code_hash: string; hash_type: string; args: string }

/** One contract cell a token's type script needs, as the hub's `udt_whitelist` lists it. */
export type AssetDep =
  /** A cell pinned by out point; `dataHash` (code cells) or `typeHash` is checked on chain. */
  | { readonly outPoint: { readonly tx_hash: string; readonly index: number }; readonly depType: "code" | "dep_group"; readonly dataHash?: string; readonly typeHash?: string }
  /** A type-id contract, found by its type-id args; its type hash is checked on chain. */
  | { readonly typeIdArgs: string; readonly typeHash: string };

export interface PocketAsset {
  /** Shown to people: "RUSD". */
  readonly name: string;
  /** The token's exact type script, args included. */
  readonly typeScript: Script;
  readonly cellDeps: readonly AssetDep[];
}

/** Which channel a call is about: the CKB channel, or the channel in this token. */
export type AssetChoice = "ckb" | PocketAsset;

const CKB = 100_000_000n;

/** The xUDT contract Fiber's dev chain deploys (its config whitelists it as XUDT, data2, any args). */
export const DEV_XUDT = {
  codeHash: "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95",
  /** The dev chain's genesis cell holding the xUDT binary (tests/nodes/2/config.yml). */
  dep: { outPoint: { tx_hash: "0x7356d5ef39a7b94cba963cc3a2721df3868ebfef775804006b7bfb3f5ae37da4", index: 9 }, depType: "code" },
} as const;

/** A token on the dev chain: an XUDT instance (its args name the issuer). */
export function devTokenAsset(typeScript: Script, name = "RUSD"): PocketAsset {
  if (typeScript.code_hash.toLowerCase() !== DEV_XUDT.codeHash || typeScript.hash_type !== "data2") {
    throw new Error("A dev-chain token must be an XUDT instance (data2 xUDT code hash)");
  }
  return { name, typeScript: normalizeScript(typeScript), cellDeps: [{ ...DEV_XUDT.dep, dataHash: DEV_XUDT.codeHash }] };
}

/** RUSD on the CKB testnet, exactly as Fiber v0.11.0-rc2 config/testnet/config.yml whitelists it. */
export const TESTNET_RUSD: PocketAsset = {
  name: "RUSD",
  typeScript: {
    code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
    hash_type: "type",
    args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
  },
  cellDeps: [{ typeIdArgs: "0x97d30b723c0b2c66e9cb8d4d0df4ab5d7222cbb00d4a9a2055ce2e5d7f0d8b0f", typeHash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a" }],
};

export function normalizeScript(s: Script): Script {
  return { code_hash: s.code_hash.toLowerCase(), hash_type: s.hash_type.toLowerCase(), args: s.args.toLowerCase() };
}

export function sameScript(a: Script | null | undefined, b: Script | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const x = normalizeScript(a);
  const y = normalizeScript(b);
  return x.code_hash === y.code_hash && x.hash_type === y.hash_type && x.args === y.args;
}

export function isToken(asset: AssetChoice | undefined): asset is PocketAsset {
  return !!asset && asset !== "ckb";
}

/** Plain CKB kept in the pocket's fee reserve while it holds a token channel. */
export const TOKEN_FEE_RESERVE_SHANNONS = 100n * CKB;
/** Fiber's `DEFAULT_MIN_SHUTDOWN_FEE`: 1 CKB set aside for the closing fee. */
const MIN_SHUTDOWN_FEE = CKB;
/** Fiber's `ChannelFeatures::LOCK_ARGS_LEN`: the reserve covers at least a 58-byte-args lock. */
const COMMITMENT_LOCK_ARGS_LEN = 58;

const hexLen = (h: string) => (h.length - 2) / 2;

/**
 * CKB a token channel locks from this side (Fiber `reserved_capacity`): the occupied capacity of
 * a token cell under the shutdown lock (args at least 58 bytes), plus 1 CKB for the closing fee.
 * The wallet pays this in CKB on top of the tokens; it comes back when the channel closes.
 */
export function tokenChannelCkbReserve(shutdownScript: Script, asset: PocketAsset): bigint {
  const lockBytes = 32 + 1 + Math.max(hexLen(shutdownScript.args), COMMITMENT_LOCK_ARGS_LEN);
  const typeBytes = 32 + 1 + hexLen(asset.typeScript.args);
  return BigInt(8 + lockBytes + typeBytes + 16) * CKB + MIN_SHUTDOWN_FEE;
}

/** The contract cell list the WASM verifies (`configureAssets`), with type-id deps resolved. */
export interface DeployedDep { tx_hash: string; index: number; dep_type: number; type_hash?: string; data_hash?: string }

const TYPE_ID_CODE_HASH = "0x00000000000000000000000000000000000000000000000000545950455f4944";

export async function resolveAssetDeps(asset: PocketAsset, ckb: (method: string, params: unknown[]) => Promise<unknown>): Promise<DeployedDep[]> {
  const out: DeployedDep[] = [];
  for (const dep of asset.cellDeps) {
    if ("typeIdArgs" in dep) {
      const res = (await ckb("get_cells", [{ script: { code_hash: TYPE_ID_CODE_HASH, hash_type: "type", args: dep.typeIdArgs }, script_type: "type" }, "asc", "0x2"])) as { objects: Array<{ out_point: { tx_hash: string; index: string } }> };
      const only = res.objects.length === 1 ? res.objects[0] : undefined;
      if (!only) throw new Error(`${asset.name}'s contract couldn't be found on the network; try again later.`);
      out.push({ tx_hash: only.out_point.tx_hash, index: Number(only.out_point.index), dep_type: 0, type_hash: dep.typeHash });
    } else {
      out.push({ tx_hash: dep.outPoint.tx_hash, index: dep.outPoint.index, dep_type: dep.depType === "code" ? 0 : 1,
        ...(dep.dataHash ? { data_hash: dep.dataHash } : {}), ...(dep.typeHash ? { type_hash: dep.typeHash } : {}) });
    }
  }
  return out;
}

/** The `{script, cell_deps}` list `configureAssets` takes. */
export async function trustedAssetsJson(assets: readonly PocketAsset[], ckb: (method: string, params: unknown[]) => Promise<unknown>): Promise<string> {
  const list = [];
  for (const a of assets) list.push({ script: a.typeScript, cell_deps: await resolveAssetDeps(a, ckb) });
  return JSON.stringify(list);
}

/** The testnet's secp256k1 sighash dep group (the fee reserve's lock). */
export const TESTNET_SIGHASH_DEP = { out_point: { tx_hash: "0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", index: "0x0" }, dep_type: "dep_group" } as const;

/** The sighash dep group as a CKB JSON cell dep: pinned per network; on the dev chain, genesis's second transaction. */
export async function sighashDep(chain: PocketChain, ckb: (method: string, params: unknown[]) => Promise<unknown>): Promise<{ out_point: { tx_hash: string; index: string }; dep_type: string }> {
  const pinned = networkProfile(chain).deployment;
  if (pinned) return { out_point: { tx_hash: pinned.sighashDepGroup, index: "0x0" }, dep_type: "dep_group" };
  const genesis = (await ckb("get_block_by_number", ["0x0"])) as { transactions: Array<{ hash: string }> };
  const group = genesis.transactions[1]?.hash;
  if (!group) throw new Error("The dev chain's genesis has no dep group");
  return { out_point: { tx_hash: group, index: "0x0" }, dep_type: "dep_group" };
}

/** Sum of a token held at `lock` (xUDT amounts are the first 16 data bytes, little-endian). */
export async function tokenBalanceAt(lock: Script, asset: PocketAsset, ckb: (method: string, params: unknown[]) => Promise<unknown>): Promise<bigint> {
  let total = 0n;
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = (await ckb("get_cells", [{ script: lock, script_type: "lock", filter: { script: asset.typeScript } }, "asc", "0x64", ...(cursor ? [cursor] : [])])) as { objects: Array<{ output_data: string }>; last_cursor: string };
    for (const o of res.objects) total += leU128(o.output_data);
    if (res.objects.length < 100) break;
    cursor = res.last_cursor;
  }
  return total;
}

export function leU128(dataHex: string): bigint {
  const bytes = dataHex.slice(2, 34);
  if (bytes.length < 32) return 0n;
  let v = 0n;
  for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(bytes.slice(i, i + 2), 16));
  return v;
}
