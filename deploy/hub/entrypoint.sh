#!/bin/sh
# Start the hub from secrets passed in by compose. Nothing secret is baked into the image.
set -eu
: "${HUB_CKB_PRIVATE_KEY:?set it in deploy/.env (setup.sh makes one)}"
: "${HUB_BISCUIT_PUBLIC_KEY:?set it in deploy/.env}"
: "${HUB_BISCUIT_PRIVATE_KEY:?set it in deploy/.env}"
: "${FIBER_SECRET_KEY_PASSWORD:?set it in deploy/.env}"
umask 077
mkdir -p /data/ckb
# fnn reads the funding key from ckb/key on first start and then keeps it encrypted with the password.
[ -f /data/ckb/key ] || printf '%s' "${HUB_CKB_PRIVATE_KEY#0x}" > /data/ckb/key
printf '%s' "$HUB_BISCUIT_PRIVATE_KEY" > /data/biscuit.key
cp /etc/fiber/config.yml /data/config.yml
export FIBER_SECRET_KEY_PASSWORD
# Auto-accept is off by default (0): the app accepts each pocket's opening with a contribution that
# fits the pocket (ADR-156, apps/web/lib/ckb-accept.ts). A non-zero value restores Fiber's fixed
# contribution to every opening.
exec fnn -c /data/config.yml -d /data \
  --fiber-auto-accept-channel-ckb-funding-amount "${HUB_AUTO_ACCEPT_SHANNONS:-0}" \
  --rpc-biscuit-public-key "$HUB_BISCUIT_PUBLIC_KEY" \
  --rpc-biscuit-private-key-path /data/biscuit.key
