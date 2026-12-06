/**
 * SHA-256 of the pocket's files, pinned in the app bundle (written by scripts/pocket-integrity.mjs;
 * CI checks it). loadWasm refuses to run files that don't match, so a swapped file on the static
 * host can't take over a pocket. It does not protect against a compromised app server, which
 * serves this bundle too (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = {
  glue: "4314cd117e80f8592effbf1efd70409297b943d5cc8a48212a11c72db9218f95",
  wasm: "2907150ddded9456739feff830997e778c1a44062aae3b3fad849ff6e3d4fd9d"
} as const;
