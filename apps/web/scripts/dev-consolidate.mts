/**
 * Development chain only. Merges the dev funder's small cells into one large cell.
 *
 * Why: the hub rejects an external funding transaction when the signer adds a second input from
 * the same lock after the builder chose one ("peer-added input has the local funding source lock
 * args"). That happens when the builder picks a cell too small to cover the funding plus fee.
 * Run with the app's .env.local loaded: node scripts/dev-consolidate.mts
 */
import { ccc } from "@ckb-ccc/core";

const url = process.env.CKB_RPC_URL ?? "";
const key = process.env.DEV_FIXTURE_FUNDING_KEY ?? "";
if (process.env.DEV_CHAIN !== "true" || !url || !key) throw new Error("Development chain only: set DEV_CHAIN, CKB_RPC_URL and DEV_FIXTURE_FUNDING_KEY");
const say = (line: string) => process.stdout.write(`${line}
`);

interface GenesisBlock {
  transactions: Array<{ hash: string; outputs: Array<{ type: { code_hash: string; hash_type: ccc.HashTypeLike; args: string } | null }> }>;
}

const SMALL = ccc.fixedPointFrom(10_000);

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: unknown; error?: unknown };
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result as T;
}

// The dev chain's secp256k1 lock lives in its genesis block (dep group: transaction 1, output 0).
const genesis = await rpc<GenesisBlock>("get_block_by_number", ["0x0"]);
const genesisTx1 = genesis.transactions[1];
if (!genesisTx1) throw new Error("Unexpected genesis block");
const depGroupTx = genesisTx1.hash;
// The NervosDAO script is genesis transaction 0, output 2; CCC checks it when computing fees.
const genesisTx0 = genesis.transactions[0];
const daoType = genesisTx0?.outputs[2]?.type;
if (!genesisTx0 || !daoType) throw new Error("Unexpected genesis block: no NervosDAO type script");
const daoCodeHash = ccc.Script.from({ codeHash: daoType.code_hash, hashType: daoType.hash_type, args: daoType.args }).hash();
const client = new ccc.ClientPublicTestnet({
  url,
  scripts: {
    [ccc.KnownScript.NervosDao]: {
      codeHash: daoCodeHash,
      hashType: "type",
      cellDeps: [{ cellDep: { outPoint: { txHash: genesisTx0.hash, index: 2 }, depType: "code" } }],
    },
    [ccc.KnownScript.Secp256k1Blake160]: {
      codeHash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
      hashType: "type",
      cellDeps: [{ cellDep: { outPoint: { txHash: depGroupTx, index: 0 }, depType: "depGroup" } }],
    },
  } as never,
});
const signer = new ccc.SignerCkbPrivateKey(client, key);
const lock = (await signer.getRecommendedAddressObj()).script;

const cells: ccc.Cell[] = [];
// Plain CKB only: no type script and no data (other cells belong to other scripts).
for await (const cell of client.findCells({ script: lock, scriptType: "lock", scriptSearchMode: "exact", filter: { scriptLenRange: [0, 1], outputDataLenRange: [0, 1] }, withData: true })) cells.push(cell);
const small = cells.filter((c) => c.cellOutput.capacity < SMALL);
const big = cells.filter((c) => c.cellOutput.capacity >= SMALL).sort((a, b) => (a.cellOutput.capacity < b.cellOutput.capacity ? -1 : 1));
say(`funder cells: ${cells.length}, small: ${small.length}`);
if (small.length === 0) process.exit(0);
if (!big[0]) throw new Error("No large cell to merge into");

const inputs = [...small, big[0]];
const total = inputs.reduce((s, c) => s + c.cellOutput.capacity, 0n);
// One output, a handful of inputs: well under 2 KB, so 0.0001 CKB covers 1000 shannons/KB.
const FEE = 10_000n;
const tx = ccc.Transaction.from({
  inputs: inputs.map((c) => ({ previousOutput: c.outPoint, cellOutput: c.cellOutput, outputData: c.outputData })),
  outputs: [{ lock, capacity: total - FEE }],
  outputsData: ["0x"],
});
await tx.addCellDepsOfKnownScripts(client, ccc.KnownScript.Secp256k1Blake160);
// Sign the one script group by hand: CCC's signer helpers want every known script configured.
await tx.prepareSighashAllWitness(lock, 65, client);
const info = await tx.getSignHashInfo(lock, client);
if (!info) throw new Error("Nothing to sign");
const signature = await signer._signMessage(info.message);
const witness = tx.getWitnessArgsAt(info.position) ?? ccc.WitnessArgs.from({});
witness.lock = signature;
tx.setWitnessArgsAt(info.position, witness);
const signed = tx;
const hash = await client.sendTransaction(signed);
say(`merged ${inputs.length} cells into one: ${hash}`);
