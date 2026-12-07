import "server-only";
import { settlementOf, udtAmount, type ChannelSettlement } from "@tsunagu/core";
import { gateway, type ChainScript } from "./server";

type Script = { code_hash: string; hash_type: string; args: string };

/** Total capacity under `lock`, in shannons; with `plainOnly`, only cells without a type script. */
export async function capacityAt(lock: Script, plainOnly: boolean): Promise<bigint> {
  const r = (await gateway.ckb("get_cells_capacity", [{ script: lock, script_type: "lock", ...(plainOnly ? { filter: { script_len_range: ["0x0", "0x1"] } } : {}) }])) as { capacity: string } | null;
  return r ? BigInt(r.capacity) : 0n;
}

/** Token base units of `token` held under `lock`, from the chain's indexer. */
export async function tokenAt(lock: Script, token: ChainScript): Promise<bigint> {
  let total = 0n;
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = (await gateway.ckb("get_cells", [{ script: lock, script_type: "lock", filter: { script: token } }, "asc", "0x64", ...(cursor ? [cursor] : [])])) as { objects: Array<{ output_data: string }>; last_cursor: string };
    for (const o of res.objects) total += udtAmount(o.output_data);
    if (res.objects.length < 100) break;
    cursor = res.last_cursor;
  }
  return total;
}

/**
 * A force-closed channel's settlement on chain, read by the server itself: whether it is complete
 * and what its own transactions paid `destination`, in the channel's units (@tsunagu/core
 * settlementOf, ADR-35). For a CKB channel only cells without a type script count; for a token
 * channel, that token's amount.
 */
export function settlement(commitmentTxHash: string, destination: Script, udt: ChainScript | null): Promise<ChannelSettlement> {
  return settlementOf((method, params) => gateway.ckb(method, params), commitmentTxHash, destination, udt);
}
