#!/bin/sh
# Start the hub from secrets passed in by compose. Nothing secret is baked into the image.
#
#   hub-entrypoint            run the hub (the default)
#   hub-entrypoint migrate    copy the store aside, answer fnn's store-migration prompt with "y",
#                             then run the hub in the foreground (deploy/RUNBOOK.md, "Upgrading fnn")
#   hub-entrypoint validate   check the store's integrity and exit (fnn --check-validate)
#
# fnn asks "Continue? [y/N]" on stdin when a new release must migrate the store
# (fiber-bin/src/main.rs, cli_confirm). A normal start reads stdin from /dev/null, so that question
# is answered "no" at once and fnn exits with "Database migration required" in the log. It never
# waits on a prompt nobody can see, and never migrates without an operator choosing to.
set -eu
mode="${1:-run}"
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
set -- -c /data/config.yml -d /data \
  --fiber-auto-accept-channel-ckb-funding-amount "${HUB_AUTO_ACCEPT_SHANNONS:-0}" \
  --rpc-biscuit-public-key "$HUB_BISCUIT_PUBLIC_KEY" \
  --rpc-biscuit-private-key-path /data/biscuit.key
# The CKB node the hub watches the chain through; the config file's public node when unset.
[ -z "${HUB_CKB_RPC_URL:-}" ] || set -- "$@" --ckb-node-rpc-url "$HUB_CKB_RPC_URL"

case "$mode" in
  run)
    exec fnn "$@" < /dev/null
    ;;
  validate)
    exec fnn "$@" --check-validate < /dev/null
    ;;
  migrate)
    store=/data/fiber/store
    if [ -d "$store" ]; then
      copy="/data/pre-migrate-$(date -u +%Y%m%dT%H%M%SZ)"
      echo "Copying the store to $copy before migrating (the hub must be stopped)…" >&2
      cp -a "$store" "$copy"
    fi
    echo "Answering the store-migration prompt with y. Stop with Ctrl-C once the hub is up, then start the service again." >&2
    # fnn reads one line; `yes` (coreutils) then blocks on the full pipe, which is harmless.
    yes y | fnn "$@"
    ;;
  *)
    echo "usage: hub-entrypoint [run|migrate|validate]" >&2
    exit 64
    ;;
esac
