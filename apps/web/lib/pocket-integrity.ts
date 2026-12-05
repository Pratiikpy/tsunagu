/**
 * SHA-256 of the pocket's files, pinned in the app bundle (written by scripts/pocket-integrity.mjs;
 * CI checks it). loadWasm refuses to run files that don't match, so a swapped file on the static
 * host can't take over a pocket. It does not protect against a compromised app server, which
 * serves this bundle too (docs/TECHNICAL.md, Security model).
 */
export const POCKET_INTEGRITY = {
  glue: "d0cb2aea3375c0335ecbc38d4af005110cc26451c39705a8469fe4bc80af1bf5",
  wasm: "bde571ca55093e5c156a145cabc5bcc18bff0e42e3f618129bcf89e3458c8383"
} as const;
