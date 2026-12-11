#!/usr/bin/env bash
# One-time setup for a Tsunagu deployment on the CKB testnet. Makes every secret fresh, writes
# deploy/.env (mode 600), starts the hub and records its node id. Then fund the hub and start the rest.
#   ./setup.sh https://tsunagu.example.com
set -euo pipefail
cd "$(dirname "$0")"
ORIGIN="${1:?usage: ./setup.sh https://your-domain (the public https address of the app)}"
case "$ORIGIN" in https://*|http://localhost*) ;; *) echo "The address must be https:// (passkeys need it)"; exit 1;; esac
if [ -f .env ] && [ "${2:-}" != "--force" ]; then echo ".env exists; refusing to replace its secrets (add --force to start over)"; exit 1; fi
hex() { openssl rand -hex "$1"; }
host="${ORIGIN#*://}"; host="${host%%/*}"; host="${host%%:*}"

echo "Building images (the first build compiles the oracle and the app; allow several minutes)…"
docker compose build

echo "Making the hub's keys and the operator token…"
ckb_key="0x$(hex 32)"
# A throwaway Node container with pinned tools: the Biscuit library for the hub's RPC keys, and
# CCC to turn the hub's funding key into its testnet address. Nothing leaves this machine.
tools=$(docker run --rm -e KEY="$ckb_key" -v "$PWD/mint-operator-token.mjs:/mint.mjs:ro" node:24-bookworm-slim sh -c '
  cd /tmp && npm i --silent --no-audit --no-fund @biscuit-auth/biscuit-wasm@0.6.0 @ckb-ccc/core@1.24.0 >/dev/null 2>&1 &&
  cp /mint.mjs . && node --experimental-wasm-modules --no-warnings mint.mjs &&
  node --input-type=module -e "import { ccc } from \"@ckb-ccc/core\"; const s = new ccc.SignerCkbPrivateKey(new ccc.ClientPublicTestnet(), process.env.KEY); console.log(\"HUB_CKB_ADDRESS=\" + await s.getRecommendedAddress());"')
biscuit=$(printf '%s\n' "$tools" | grep -E '^(HUB_BISCUIT_|LSP_OPERATOR_TOKEN=)')
address=$(printf '%s\n' "$tools" | sed -n 's/^HUB_CKB_ADDRESS=//p')
[ -n "$address" ] && [ -n "$biscuit" ] || { echo "Couldn't make the keys (is Docker online?)"; exit 1; }
vapid=$(docker compose run --rm --no-deps -w /app/packages/notify web node -e \
  'const w=require("web-push");const k=w.generateVAPIDKeys();console.log("VAPID_PUBLIC_KEY="+k.publicKey+"\nVAPID_PRIVATE_KEY="+k.privateKey)')

umask 077
cat > .env <<ENV
RP_ORIGIN=$ORIGIN
RP_ID=$host
VAPID_SUBJECT=$ORIGIN
POSTGRES_PASSWORD=$(hex 24)
TOKEN_KEY=$(hex 32)
TSUNAGU_ORACLE_SECRET=$(hex 32)
FIBER_SECRET_KEY_PASSWORD=$(hex 24)
HUB_CKB_PRIVATE_KEY=$ckb_key
HUB_CKB_ADDRESS=$address
$biscuit
$vapid
ENV

echo "Starting the hub to learn its node id…"
docker compose up -d hub
token=$(grep ^LSP_OPERATOR_TOKEN= .env | cut -d= -f2-)
for _ in $(seq 1 60); do
  id=$(docker compose exec -T hub curl -s -m 5 http://127.0.0.1:8227 -H 'content-type: application/json' -H "authorization: Bearer $token" \
    -d '{"jsonrpc":"2.0","id":1,"method":"node_info","params":[]}' | sed -n 's/.*"pubkey":"\([0-9a-f]*\)".*/\1/p') || true
  [ -n "$id" ] && break; sleep 2
done
[ -n "${id:-}" ] || { echo "The hub didn't answer; see: docker compose logs hub"; exit 1; }
echo "LSP_NODE_ID=$id" >> .env

cat <<MSG

Done. Secrets are in deploy/.env (keep it private and backed up: losing it loses the hub's funds).
1. Fund the hub: send testnet CKB to $address (https://faucet.nervos.org).
   The hub opens one pocket per person and needs many coins: after funding, split them with
   apps/web/scripts/hub-split-cells.mjs (see docs/TECHNICAL.md).
2. Start everything:  docker compose up -d
3. Put HTTPS in front of 127.0.0.1:\${APP_PORT:-3000} for $ORIGIN (deploy/README.md has a Caddy example).
4. Copy deploy/backups off the server on a timer, and set ALERT_WEBHOOK_URL (deploy/RUNBOOK.md).
MSG
