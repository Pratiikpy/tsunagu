// Split a Fiber hub's on-chain balance into many cells (operations tool).
//
// The hub adds its own liquidity to every pocket it accepts. An opening reserves the cell it funds
// from until the funding is signed or times out (5 minutes), so a hub whose balance sits in one
// cell can open only one pocket at a time; the next is aborted ("TxAbort ... Funding failed").
// Run this when the hub has few cells:
//   HUB_FUNDING_KEY=0x... CKB_RPC_URL=https://testnet.ckbapp.dev/ node scripts/hub-split-cells.mjs 20 350
// (20 cells of 350 CKB; the rest stays as change). The key is read from the environment only.
import { ccc } from "@ckb-ccc/core";

const [count = "20", each = "350"] = process.argv.slice(2);
const key = process.env.HUB_FUNDING_KEY;
if (!key) throw new Error("Set HUB_FUNDING_KEY to the hub's CKB funding key");
const url = process.env.CKB_RPC_URL ?? "https://testnet.ckbapp.dev/";
const client = url.includes("testnet") ? new ccc.ClientPublicTestnet({ url }) : new ccc.ClientPublicMainnet({ url });
const signer = new ccc.SignerCkbPrivateKey(client, key);
const lock = (await signer.getRecommendedAddressObj()).script;
const n = Number(count);
if (!Number.isInteger(n) || n < 2 || n > 200) throw new Error("count must be 2 to 200");
const tx = ccc.Transaction.from({ outputs: Array.from({ length: n }, () => ({ lock, capacity: ccc.fixedPointFrom(each) })), outputsData: Array.from({ length: n }, () => "0x") });
await tx.completeInputsByCapacity(signer);
await tx.completeFeeBy(signer, 1000);
const hash = await signer.sendTransaction(tx);
console.log(`split into ${n} cells of ${each} CKB: ${hash}`);
process.exit(0);
