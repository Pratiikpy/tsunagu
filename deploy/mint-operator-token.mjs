// Make the hub's Biscuit key pair and the operator token the app and worker use (Fiber biscuit auth).
// Run in a scratch directory with @biscuit-auth/biscuit-wasm@0.6.0 installed:
//   node --experimental-wasm-modules mint-operator-token.mjs            -> new key pair + token
//   node --experimental-wasm-modules mint-operator-token.mjs <private>  -> token for an existing key
// Prints KEY=value lines. The private key is the hub's signing secret; keep it out of the repository.
import { KeyPair, PrivateKey, biscuit } from "@biscuit-auth/biscuit-wasm";

const pair = process.argv[2] ? KeyPair.fromPrivateKey(PrivateKey.fromString(process.argv[2])) : new KeyPair();

// Exactly what Tsunagu calls on the hub (packages/gateway): channels, invoices, payments, the
// hosted LSP, node info, peers and the tenants' watchtower. No dev, pprof or cross-chain rights.
const token = biscuit`
  read("channels"); write("channels");
  read("invoices"); write("invoices");
  read("payments"); write("payments");
  read("lsp"); write("lsp");
  read("node");
  read("peers"); write("peers");
  read("graph");
  read("watchtower"); write("watchtower");
`.build(pair.getPrivateKey());

process.stdout.write(`HUB_BISCUIT_PUBLIC_KEY=${pair.getPublicKey().toString()}\n`);
if (!process.argv[2]) process.stdout.write(`HUB_BISCUIT_PRIVATE_KEY=${pair.getPrivateKey().toString()}\n`);
process.stdout.write(`LSP_OPERATOR_TOKEN=${token.toBase64()}\n`);
