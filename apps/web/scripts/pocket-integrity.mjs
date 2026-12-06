// Publish and pin the pocket's WASM and its JavaScript glue (see lib/pocket-integrity.ts).
//   node scripts/pocket-integrity.mjs <dir>    publish a fresh build from <dir> and pin it
//   node scripts/pocket-integrity.mjs --check  fail if a pinned file is missing or differs
//
// Each build is published under its own content-addressed names (tsunagu_pocket_wasm.<sha>.js and
// tsunagu_pocket_wasm_bg.<sha>.wasm). A server started from an older build keeps serving the files
// it pinned, because a new build never overwrites them: public/ is read from disk at request time,
// so overwriting fixed names once broke every running server whose bundle pinned the old hashes.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "lib/pocket-integrity.ts");
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

function render(pins) {
  return `/**
 * The pocket's files, published under content-addressed names and pinned by SHA-256 in the app
 * bundle (written by scripts/pocket-integrity.mjs; CI checks it). loadWasm fetches exactly these
 * files and refuses bytes that don't match, so a swapped file on the static host can't take over a
 * pocket. It does not protect against a compromised app server, which serves this bundle too
 * (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = ${JSON.stringify(pins, null, 2).replace(/"(\w+)":/g, "$1:")} as const;
`;
}

if (process.argv.includes("--check")) {
  const text = readFileSync(target, "utf8");
  const pins = Object.fromEntries([...text.matchAll(/(\w+): "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  for (const [file, hash] of [[pins.glueFile, pins.glue], [pins.wasmFile, pins.wasm]]) {
    const path = join(root, "public", file ?? "");
    if (!file || !existsSync(path) || sha(path) !== hash) {
      console.error(`pinned pocket file ${file} is missing or differs: rebuild the pocket (packages/pocket/build-wasm.sh)`);
      process.exit(1);
    }
  }
  if (text !== render({ glue: pins.glue, wasm: pins.wasm, glueFile: pins.glueFile, wasmFile: pins.wasmFile })) {
    console.error("lib/pocket-integrity.ts is not in the form this script writes");
    process.exit(1);
  }
  console.log("pocket integrity ok");
} else {
  const from = process.argv[2];
  if (!from) { console.error("usage: node scripts/pocket-integrity.mjs <build dir> | --check"); process.exit(2); }
  const glue = sha(join(from, "tsunagu_pocket_wasm.js"));
  const wasm = sha(join(from, "tsunagu_pocket_wasm_bg.wasm"));
  const glueFile = `pocket/tsunagu_pocket_wasm.${glue.slice(0, 16)}.js`;
  const wasmFile = `pocket/tsunagu_pocket_wasm_bg.${wasm.slice(0, 16)}.wasm`;
  copyFileSync(join(from, "tsunagu_pocket_wasm.js"), join(root, "public", glueFile));
  copyFileSync(join(from, "tsunagu_pocket_wasm_bg.wasm"), join(root, "public", wasmFile));
  writeFileSync(target, render({ glue, wasm, glueFile, wasmFile }));
  console.log("published and pinned", { glueFile, wasmFile });
}
