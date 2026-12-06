#!/usr/bin/env bash
# Build the pocket WASM (in WSL, where the Rust toolchain lives), publish it into the web app under
# content-addressed names and pin its hashes (apps/web/scripts/pocket-integrity.mjs).
# Usage from Windows Git Bash: bash packages/pocket/build-wasm.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WSL_ROOT="/mnt/c${ROOT#/c}"
MSYS_NO_PATHCONV=1 wsl -d Ubuntu-22.04 -- bash -lc "source ~/.cargo/env 2>/dev/null; export CARGO_TARGET_DIR=\$HOME/.cache/tsunagu-pocket-target; cd '$WSL_ROOT/packages/pocket/rust/wasm' && wasm-pack build --target web --release --out-dir \$HOME/.cache/tsunagu-pocket-pkg >/dev/null 2>&1 && mkdir -p '$WSL_ROOT/packages/pocket/pkg' && cp \$HOME/.cache/tsunagu-pocket-pkg/tsunagu_pocket_wasm.js \$HOME/.cache/tsunagu-pocket-pkg/tsunagu_pocket_wasm_bg.wasm '$WSL_ROOT/packages/pocket/pkg/'"
node "$ROOT/apps/web/scripts/pocket-integrity.mjs" "$ROOT/packages/pocket/pkg"
