import "server-only";
import { gateway, type ChainScript } from "./server";

type Script = { code_hash: string; hash_type: string; args: string };

/** Total capacity under `lock`, in shannons; with `plainOnly`, only cells without a type script. */
export async function capacityAt(lock: Script, plainOnly: boolean): Promise<bigint> {
  const r = (await gateway.ckb("get_cells_capacity", [{ script: lock, script_type: "lock", ...(plainOnly ? { filter: { script_len_range: ["0x0", "0x1"] } } : {}) }])) as { capacity: string } | null;
  return r ? BigInt(r.capacity) : 0n;
}

/** The first 16 data bytes of an xUDT cell, little-endian. */
function amountOf(data: string): bigint {
  const hex = data.slice(2, 34);
  if (hex.length < 32) return 0n;
  let v = 0n;
  for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16));
  return v;
}

/** Token base units of `token` held under `lock`, from the chain's indexer. */
export async function tokenAt(lock: Script, token: ChainScript): Promise<bigint> {
  let total = 0n;
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = (await gateway.ckb("get_cells", [{ script: lock, script_type: "lock", filter: { script: token } }, "asc", "0x64", ...(cursor ? [cursor] : [])])) as { objects: Array<{ output_data: string }>; last_cursor: string };
    for (const o of res.objects) total += amountOf(o.output_data);
    if (res.objects.length < 100) break;
    cursor = res.last_cursor;
  }
  return total;
}

type Tx = { inputs: Array<{ previous_output: { tx_hash: string } }>; outputs: Array<{ capacity: string; lock: Script; type: Script | null }>; outputs_data: string[] };

const sameLock = (a: Script, b: Script) => a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();

/** How many settlement steps can follow a force close (one per held payment, plus the balance). */
const MAX_SETTLEMENT_DEPTH = 12;
/** How many of the destination's latest transactions are looked through. */
const MAX_DESTINATION_TXS = 100;

/**
 * What a force-closed channel actually paid to `destination`, in the channel's units: the outputs to
 * `destination` of transactions that descend from the channel's own commitment transaction (the
 * hub's `shutdown_transaction_hash` once the close confirmed), following Fiber's settlement steps
 * back to it. A deposit from anywhere else, however large, never counts. For a CKB channel only
 * cells without a type script are counted; for a token channel, that token's amount.
 */
export async function settledTo(commitmentTxHash: string, destination: Script, udt: ChainScript | null): Promise<bigint> {
  const commitment = commitmentTxHash.toLowerCase();
  const txs = new Map<string, Tx | null>();
  const getTx = async (hash: string): Promise<Tx | null> => {
    if (!txs.has(hash)) {
      const r = (await gateway.ckb("get_transaction", [hash])) as { transaction: Tx | null } | null;
      txs.set(hash, r?.transaction ?? null);
    }
    return txs.get(hash) ?? null;
  };
  const descends = new Map<string, boolean>();
  const fromCommitment = async (hash: string, depth: number): Promise<boolean> => {
    if (hash.toLowerCase() === commitment) return true;
    if (depth >= MAX_SETTLEMENT_DEPTH) return false;
    const known = descends.get(hash);
    if (known !== undefined) return known;
    const tx = await getTx(hash);
    let found = false;
    for (const input of tx?.inputs ?? []) {
      if (await fromCommitment(input.previous_output.tx_hash, depth + 1)) { found = true; break; }
    }
    descends.set(hash, found);
    return found;
  };
  const listed = (await gateway.ckb("get_transactions", [{ script: destination, script_type: "lock", group_by_transaction: true }, "desc", `0x${MAX_DESTINATION_TXS.toString(16)}`])) as { objects: Array<{ tx_hash: string }> } | null;
  let total = 0n;
  for (const { tx_hash: hash } of listed?.objects ?? []) {
    if (!(await fromCommitment(hash, 0))) continue;
    const tx = await getTx(hash);
    tx?.outputs.forEach((o, i) => {
      if (!sameLock(o.lock, destination)) return;
      if (udt) {
        if (o.type && sameLock(o.type, udt)) total += amountOf(tx.outputs_data[i] ?? "0x");
      } else if (!o.type) {
        total += BigInt(o.capacity);
      }
    });
  }
  return total;
}
