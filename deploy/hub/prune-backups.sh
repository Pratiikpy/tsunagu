#!/bin/sh
# Keep the hub's disk from filling (deploy/RUNBOOK.md, "Disk full").
#
# fnn's store actor writes a full checkpoint of the store to <data>/fiber/backups/<millis>/ on
# every high-priority change (at most one a minute) and once a day, and never deletes one
# (fiber-bin/src/main.rs backup_interval_hours: 24; store/actor.rs do_backup). On the dev hub that
# was 1,406 checkpoints and about 64 GB in five days. This keeps the newest HUB_BACKUP_KEEP
# checkpoints and deletes the rest, then reports how full the disk is.
#
#   prune-backups.sh once    prune once and exit
#   prune-backups.sh loop    prune every HUB_PRUNE_INTERVAL_S seconds (the hub-prune service)
#
# Settings (environment):
#   HUB_BACKUP_DIR        default /data/fiber/backups
#   HUB_BACKUP_KEEP       checkpoints to keep, default 20 (at least 2)
#   HUB_PRUNE_INTERVAL_S  default 1800
#   HUB_DISK_ALERT_PCT    log an error, and post to ALERT_WEBHOOK_URL, at or above this use; default 70
#   ALERT_WEBHOOK_URL     optional; receives {"text","content","event","level","service","detail"}
set -eu
dir="${HUB_BACKUP_DIR:-/data/fiber/backups}"
keep="${HUB_BACKUP_KEEP:-20}"
interval="${HUB_PRUNE_INTERVAL_S:-1800}"
alert_pct="${HUB_DISK_ALERT_PCT:-70}"

case "$keep" in ''|*[!0-9]*) echo "HUB_BACKUP_KEEP must be a whole number" >&2; exit 64;; esac
case "$interval" in ''|*[!0-9]*) echo "HUB_PRUNE_INTERVAL_S must be a whole number" >&2; exit 64;; esac
case "$alert_pct" in ''|*[!0-9]*) echo "HUB_DISK_ALERT_PCT must be a whole number" >&2; exit 64;; esac
# Never prune down to nothing: the newest checkpoint is the one an off-box backup copies.
[ "$keep" -ge 2 ] || keep=2

log() { # level event detail-json
  printf '{"level":"%s","event":"%s","at":"%s","service":"hub-prune",%s}\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$3"
}

alert() { # event summary detail-json
  log error "$1" "$3" >&2
  [ -n "${ALERT_WEBHOOK_URL:-}" ] || return 0
  body=$(printf '{"text":"%s","content":"%s","event":"%s","level":"error","service":"hub-prune","detail":{%s}}' "$2" "$2" "$1" "$3")
  curl -fsS -m 10 -H 'content-type: application/json' -d "$body" "$ALERT_WEBHOOK_URL" > /dev/null 2>&1 \
    || log error alert.webhook_failed '"reason":"the alert webhook did not accept the post"' >&2
}

prune_once() {
  if [ ! -d "$dir" ]; then
    log info hub.prune "\"dir\":\"$dir\",\"removed\":0,\"kept\":0,\"note\":\"no backups yet\""
    return 0
  fi
  # Checkpoint folders are named by their creation time in milliseconds; anything else is left alone.
  total=$(find "$dir" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*' | sed 's#.*/##' | grep -E '^[0-9]+$' | wc -l)
  removed=0
  if [ "$total" -gt "$keep" ]; then
    for name in $(find "$dir" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*' | sed 's#.*/##' | grep -E '^[0-9]+$' | sort -n | head -n "$((total - keep))"); do
      rm -rf -- "${dir:?}/$name"
      removed=$((removed + 1))
    done
  fi
  log info hub.prune "\"dir\":\"$dir\",\"removed\":$removed,\"kept\":$((total - removed))"

  # Use of the filesystem holding the hub's data, as a whole percentage.
  used=$(df -P "$dir" | awk 'NR == 2 { sub("%", "", $5); print $5 }')
  case "$used" in ''|*[!0-9]*) return 0;; esac
  if [ "$used" -ge "$alert_pct" ]; then
    alert hub.disk "Tsunagu hub disk is ${used}% full" "\"used_pct\":$used,\"alert_pct\":$alert_pct,\"dir\":\"$dir\""
  fi
}

case "${1:-once}" in
  once) prune_once ;;
  loop)
    while :; do
      prune_once || log error hub.prune_failed '"reason":"see the lines above"' >&2
      sleep "$interval"
    done
    ;;
  *) echo "usage: prune-backups.sh [once|loop]" >&2; exit 64 ;;
esac
