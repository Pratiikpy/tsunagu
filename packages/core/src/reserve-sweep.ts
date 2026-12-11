/**
 * The only transaction Tsunagu relays for a pocket (audit 06, L4): sending the pocket's plain-CKB
 * fee reserve home. The pocket (and the recovery page) builds it from cells under its reserve key,
 * one secp256k1 sighash lock, and sends everything to one output at the person's own address
 * (`sweep_tx` in the pocket's Rust). Anything else (other scripts, typed cells, data, several
 * outputs) is refused before it reaches the CKB node, so the server is not a relay for arbitrary
 * transactions.
 *
 * The node's own outputs validator is not this check: in CKB 0.210 `send_transaction` defaults to
 * "passthrough", and its "well_known_scripts_only" mode would refuse a JoyID destination, which is
 * how many people receive. Every script is still verified in full by the node.
 */

/** secp256k1-blake160-sighash-all's type hash, the same on mainnet, testnet and a local dev chain. */
export const SIGHASH_ALL_CODE_HASH = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
export const MAX_SWEEP_INPUTS = 64;

export interface ChainScriptJson { code_hash: string; hash_type: string; args: string }
export interface SweepTx {
  inputs?: unknown[]; outputs?: unknown[]; outputs_data?: unknown[]; witnesses?: unknown[]; cell_deps?: unknown[]; header_deps?: unknown[];
}
/** What the chain says each input is: its lock, its type (null for none) and its data. */
export interface SpentCell { lock: ChainScriptJson; type: ChainScriptJson | null; data: string }

const sameScript = (a: ChainScriptJson, b: ChainScriptJson) =>
  a.code_hash.toLowerCase() === b.code_hash.toLowerCase() && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();
const isScript = (s: unknown): s is ChainScriptJson => {
  const v = s as ChainScriptJson | null;
  return !!v && typeof v.code_hash === "string" && typeof v.hash_type === "string" && typeof v.args === "string";
};

/** The out points a sweep spends, in order, or null when an input is malformed. */
export function sweepOutPoints(tx: SweepTx): Array<{ tx_hash: string; index: string }> | null {
  const out: Array<{ tx_hash: string; index: string }> = [];
  for (const i of tx.inputs ?? []) {
    const p = (i as { previous_output?: { tx_hash?: unknown; index?: unknown } } | null)?.previous_output;
    if (!p || typeof p.tx_hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(p.tx_hash) || typeof p.index !== "string" || !/^0x[0-9a-f]{1,8}$/i.test(p.index)) return null;
    out.push({ tx_hash: p.tx_hash, index: p.index });
  }
  return out;
}

/** Why this is not a fee-reserve sweep, or null when it is one. `spent` is what the chain says each input is. */
export function reserveSweepRefusal(tx: SweepTx, spent: readonly SpentCell[]): string | null {
  const inputs = tx.inputs ?? [];
  if (inputs.length === 0 || inputs.length > MAX_SWEEP_INPUTS) return "It must spend 1 to 64 cells";
  if (spent.length !== inputs.length) return "A cell it spends is gone";
  if ((tx.header_deps ?? []).length > 0) return "It names headers a sweep doesn't need";
  if ((tx.cell_deps ?? []).length > 1) return "It needs more scripts than a sweep does";
  if ((tx.witnesses ?? []).length > inputs.length) return "It carries more witnesses than cells";
  const outputs = tx.outputs ?? [];
  if (outputs.length !== 1) return "It must send everything to one place";
  const out = outputs[0] as { lock?: unknown; type?: unknown } | null;
  if (!out || !isScript(out.lock)) return "Its output has no lock";
  if (out.type !== null && out.type !== undefined) return "Its output carries a type";
  const data = tx.outputs_data ?? [];
  if (data.length !== 1 || data[0] !== "0x") return "Its output carries data";
  const lock = spent[0]?.lock;
  if (!lock || lock.code_hash.toLowerCase() !== SIGHASH_ALL_CODE_HASH || lock.hash_type !== "type" || !/^0x[0-9a-f]{40}$/i.test(lock.args)) {
    return "It spends cells that aren't a pocket's fee reserve";
  }
  for (const c of spent) {
    if (!sameScript(c.lock, lock)) return "It spends cells under different locks";
    if (c.type !== null) return "It spends a typed cell";
    if (c.data !== "0x") return "It spends a cell with data";
  }
  if (sameScript(out.lock, lock)) return "It sends the reserve back to itself";
  return null;
}
