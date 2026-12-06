/**
 * The pocket's files, published under content-addressed names and pinned by SHA-256 in the app
 * bundle (written by scripts/pocket-integrity.mjs; CI checks it). loadWasm fetches exactly these
 * files and refuses bytes that don't match, so a swapped file on the static host can't take over a
 * pocket. It does not protect against a compromised app server, which serves this bundle too
 * (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = {
  glue: "608b08017ccd540973e5b2bcb899ad6dc392e2ea2a7a1a1fc64f32db96508559",
  wasm: "af849dd344f53f99eabb8e722cf783ee83a5f00e3ac22a22b2502913d80b8ad5",
  glueFile: "pocket/tsunagu_pocket_wasm.608b08017ccd5409.js",
  wasmFile: "pocket/tsunagu_pocket_wasm_bg.af849dd344f53f99.wasm"
} as const;
