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
