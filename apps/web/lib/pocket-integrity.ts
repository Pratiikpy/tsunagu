/**
 * The pocket's files, published under content-addressed names and pinned by SHA-256 in the app
 * bundle (written by scripts/pocket-integrity.mjs; CI checks it). loadWasm fetches exactly these
 * files and refuses bytes that don't match, so a swapped file on the static host can't take over a
 * pocket. It does not protect against a compromised app server, which serves this bundle too
 * (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = {
  glue: "608b08017ccd540973e5b2bcb899ad6dc392e2ea2a7a1a1fc64f32db96508559",
  wasm: "efb9bb3dc70c0305385cd333c1e1fe8d0d910cf895d3453549024cb1851c96b7",
  glueFile: "pocket/tsunagu_pocket_wasm.608b08017ccd5409.js",
  wasmFile: "pocket/tsunagu_pocket_wasm_bg.efb9bb3dc70c0305.wasm"
} as const;
