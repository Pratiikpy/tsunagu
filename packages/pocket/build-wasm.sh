#!/usr/bin/env bash
# Build the pocket WASM (in WSL, where the Rust toolchain lives) and copy it into the web app.
# Usage from Windows Git Bash: bash packages/pocket/build-wasm.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WSL_ROOT="/mnt/c${ROOT#/c}"
MSYS_NO_PATHCONV=1 wsl -d Ubuntu-22.04 -- bash -lc "source ~/.cargo/env 2>/dev/null; export CARGO_TARGET_DIR=\$HOME/.cache/tsunagu-pocket-target; cd '$WSL_ROOT/packages/pocket/rust/wasm' && wasm-pack build --target web --release --out-dir \$HOME/.cache/tsunagu-pocket-pkg >/dev/null 2>&1 && rm -rf '$WSL_ROOT/apps/web/public/pocket' && mkdir -p '$WSL_ROOT/apps/web/public/pocket' && cp \$HOME/.cache/tsunagu-pocket-pkg/tsunagu_pocket_wasm.js \$HOME/.cache/tsunagu-pocket-pkg/tsunagu_pocket_wasm_bg.wasm '$WSL_ROOT/apps/web/public/pocket/'"
ls -la "$ROOT/apps/web/public/pocket"
