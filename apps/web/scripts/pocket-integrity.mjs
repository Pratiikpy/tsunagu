// Pin the pocket's WASM and its JavaScript glue by SHA-256 (see lib/pocket-integrity.ts).
//   node scripts/pocket-integrity.mjs          write the hashes after rebuilding the pocket
//   node scripts/pocket-integrity.mjs --check  fail if the files and the pinned hashes differ
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = { glue: "public/pocket/tsunagu_pocket_wasm.js", wasm: "public/pocket/tsunagu_pocket_wasm_bg.wasm" };
const sha = (p) => createHash("sha256").update(readFileSync(join(root, p))).digest("hex");
const hashes = { glue: sha(files.glue), wasm: sha(files.wasm) };
const target = join(root, "lib/pocket-integrity.ts");
const text = `/**
 * SHA-256 of the pocket's files, pinned in the app bundle (written by scripts/pocket-integrity.mjs;
 * CI checks it). loadWasm refuses to run files that don't match, so a swapped file on the static
 * host can't take over a pocket. It does not protect against a compromised app server, which
 * serves this bundle too (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = ${JSON.stringify(hashes, null, 2).replace(/"(\w+)":/g, "$1:")} as const;
`;
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== text) { console.error("pocket files and lib/pocket-integrity.ts differ: run node scripts/pocket-integrity.mjs"); process.exit(1); }
  console.log("pocket integrity ok");
} else {
  writeFileSync(target, text);
  console.log("pinned", hashes);
}
