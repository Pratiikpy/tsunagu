/**
 * The pocket's files, published under content-addressed names and pinned by SHA-256 in the app
 * bundle (written by scripts/pocket-integrity.mjs; CI checks it). loadWasm fetches exactly these
 * files and refuses bytes that don't match, so a swapped file on the static host can't take over a
 * pocket. It does not protect against a compromised app server, which serves this bundle too
 * (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = {
  glue: "94fc1237d85237a36f918e14a6fe73d0b38f56a4be9d36bb26793c0c9b0c64c1",
  wasm: "3f2ef2058ee2212b506566be9b920232043aa6d5b8eeb1fc71fc25aa877a9d91",
  glueFile: "pocket/tsunagu_pocket_wasm.94fc1237d85237a3.js",
  wasmFile: "pocket/tsunagu_pocket_wasm_bg.3f2ef2058ee2212b.wasm"
} as const;
