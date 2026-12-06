import { gateway, jsonError, log, requireUser } from "@/lib/server";

const SIGHASH_ALL = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
const CKB = 100_000_000n;
/** A pocket's fee reserve is 100 CKB; nothing larger is handed out here. */
const MAX_SHANNONS = 200n * CKB;
const FEE = 2_000n;

type Script = { code_hash: string; hash_type: string; args: string };
type Cell = { out_point: { tx_hash: string; index: string }; output: { capacity: string } };

/**
 * Development chain only: Fiber's fixture wallet sends plain CKB to a pocket's fee reserve, the
 * way a person's own wallet does on testnet. The reserve is a standard secp256k1 address whose key
 * only the pocket derives (packages/pocket assets.ts), so this route can pay only into such a lock.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!gateway.dev) return jsonError(404, "Not available");
  const body = (await request.json().catch(() => null)) as { lock?: Script; shannons?: string } | null;
  const lock = body?.lock;
  const shannons = /^\d+$/.test(body?.shannons ?? "") ? BigInt(body?.shannons as string) : 0n;
  if (!lock || lock.code_hash !== SIGHASH_ALL || lock.hash_type !== "type" || !/^0x[0-9a-f]{40}$/.test(lock.args) || shannons < 61n * CKB || shannons > MAX_SHANNONS) {
    return jsonError(400, "Malformed reserve request");
  }
  const funder = ((await gateway.dev.nodeInfo()) as { default_funding_lock_script: Script }).default_funding_lock_script;
  const cells = (await gateway.ckb("get_cells", [{ script: funder, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } }, "desc", "0x20"])) as { objects: Cell[] };
  const input = cells.objects.find((c) => BigInt(c.output.capacity) >= shannons + 200n * CKB);
  if (!input) return jsonError(503, "The development funder has no cell large enough");
  const genesis = (await gateway.ckb("get_block_by_number", ["0x0"])) as { transactions: Array<{ hash: string }> };
  const tx = {
    version: "0x0",
    cell_deps: [{ out_point: { tx_hash: genesis.transactions[1]?.hash, index: "0x0" }, dep_type: "dep_group" }],
    header_deps: [],
    inputs: [{ previous_output: input.out_point, since: "0x0" }],
    outputs: [
      { capacity: `0x${shannons.toString(16)}`, lock, type: null },
      { capacity: `0x${(BigInt(input.output.capacity) - shannons - FEE).toString(16)}`, lock: funder, type: null },
    ],
    outputs_data: ["0x", "0x"],
    witnesses: ["0x"],
  };
  try {
    const signed = (await gateway.dev.signFunding(tx)) as { signed_funding_tx: unknown };
    return Response.json({ result: await gateway.sendTransaction(signed.signed_funding_tx) });
  } catch (e) {
    log.error("dev_reserve_refused", { error: String(e) });
    return jsonError(502, "The development funder couldn't send the reserve; try again.");
  }
}
