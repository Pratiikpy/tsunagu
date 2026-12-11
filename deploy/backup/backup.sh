#!/bin/sh
# Tsunagu's backups (deploy/RUNBOOK.md, "Backups"). Runs in the `backup` compose service, from the
# postgres:17 image so pg_dump matches the server, with every data volume mounted read-only.
#
#   backup.sh once    take one backup set and exit
#   backup.sh loop    take one every BACKUP_INTERVAL_S seconds
#
# One set, in BACKUP_DIR/<UTC time>/:
#   db.dump        pg_dump custom format: one consistent snapshot of the database
#   media.tar.gz   the media volume (encrypted unlock files, page pictures; written once each)
#   oracle.tar.gz  the oracle volume (its state is replaced by atomic rename, so a copy is whole)
#   hub.tar.gz     the newest *finished* fnn checkpoint: db/ (a RocksDB checkpoint, consistent by
#                  construction), the node key sk, the encrypted funding key and tenants/<id>/sk
#   SHA256SUMS     checksums of the four files
# A set is written to a temporary folder and renamed into place only when complete, so a partial
# set never looks like a backup. The newest BACKUP_KEEP sets are kept.
#
# The hub checkpoint is for disaster recovery only. Restoring it brings back channel states that
# may be older than what the hub has since signed; fnn's --restore marks those channels Stale, and
# the runbook's rule is to close them, never to run them. Off-box copies are the host's job
# (RUNBOOK: rclone or restic of BACKUP_DIR); this script keeps the local sets.
set -eu
out_root="${BACKUP_DIR:-/backups}"
keep="${BACKUP_KEEP:-48}"
interval="${BACKUP_INTERVAL_S:-3600}"
hub_backups="${HUB_BACKUP_SOURCE:-/hub/fiber/backups}"
# A checkpoint younger than this may still be gaining its key files (store/actor.rs writes the
# store first, then sk, key and the tenants' keys), so the newest finished one is used.
settle_s="${HUB_CHECKPOINT_SETTLE_S:-120}"

for n in "$keep" "$interval" "$settle_s"; do
  case "$n" in ''|*[!0-9]*) echo "BACKUP_KEEP, BACKUP_INTERVAL_S and HUB_CHECKPOINT_SETTLE_S must be whole numbers" >&2; exit 64;; esac
done
[ "$keep" -ge 1 ] || keep=1

log() { # level event detail-json
  printf '{"level":"%s","event":"%s","at":"%s","service":"backup",%s}\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$3"
}

alert() { # event summary detail-json
  log error "$1" "$3" >&2
  [ -n "${ALERT_WEBHOOK_URL:-}" ] || return 0
  command -v curl > /dev/null 2>&1 || return 0
  body=$(printf '{"text":"%s","content":"%s","event":"%s","level":"error","service":"backup","detail":{%s}}' "$2" "$2" "$1" "$3")
  curl -fsS -m 10 -H 'content-type: application/json' -d "$body" "$ALERT_WEBHOOK_URL" > /dev/null 2>&1 || true
}

# The newest checkpoint folder at least settle_s old, or nothing.
newest_checkpoint() {
  [ -d "$hub_backups" ] || return 0
  now_ms=$(( $(date +%s) * 1000 ))
  limit=$(( now_ms - settle_s * 1000 ))
  find "$hub_backups" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*' | sed 's#.*/##' | grep -E '^[0-9]+$' | sort -n \
    | awk -v limit="$limit" '$1 <= limit { last = $1 } END { if (last != "") print last }'
}

take_set() {
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  tmp="$out_root/.partial-$stamp"
  final="$out_root/$stamp"
  umask 077
  # Each step checks its own result: `take_set || …` runs this function with `set -e` switched off.
  mkdir -p "$tmp" || return 1

  # The database: one snapshot, restorable with pg_restore (RUNBOOK, "Restore the database").
  pg_dump --format=custom --no-owner --file="$tmp/db.dump" "$DATABASE_URL" || { rm -rf -- "$tmp"; return 1; }

  tar -C "${MEDIA_SOURCE:-/media}" -czf "$tmp/media.tar.gz" . || { rm -rf -- "$tmp"; return 1; }
  tar -C "${ORACLE_SOURCE:-/oracle}" -czf "$tmp/oracle.tar.gz" . || { rm -rf -- "$tmp"; return 1; }

  checkpoint=$(newest_checkpoint)
  if [ -n "$checkpoint" ]; then
    src="$hub_backups/$checkpoint"
    # A finished checkpoint (fiber-store native.rs backup) is the RocksDB checkpoint in db/, with
    # the node key sk, the encrypted funding key `key` and tenants/<id>/sk beside it.
    if [ -f "$src/db/CURRENT" ] && [ -f "$src/sk" ] && [ -f "$src/key" ]; then
      tar -C "$hub_backups" -czf "$tmp/hub.tar.gz" "$checkpoint" || { rm -rf -- "$tmp"; return 1; }
      printf '%s\n' "$checkpoint" > "$tmp/hub-checkpoint-millis"
    else
      alert backup.hub_incomplete "Tsunagu backup: newest hub checkpoint $checkpoint is incomplete" "\"checkpoint\":\"$checkpoint\""
    fi
  else
    alert backup.hub_missing "Tsunagu backup: no finished hub checkpoint to copy" "\"dir\":\"$hub_backups\""
  fi

  (cd "$tmp" && sha256sum -- * > SHA256SUMS) || { rm -rf -- "$tmp"; return 1; }
  mv "$tmp" "$final" || return 1
  size=$(du -sk "$final" | awk '{ print $1 }')
  log info backup.done "\"set\":\"$stamp\",\"kib\":$size,\"hub_checkpoint\":\"${checkpoint:-}\""

  # Retention: the newest $keep complete sets. Partial sets from a crashed run are removed too.
  find "$out_root" -mindepth 1 -maxdepth 1 -type d -name '.partial-*' ! -name ".partial-$stamp" -exec rm -rf -- {} +
  total=$(find "$out_root" -mindepth 1 -maxdepth 1 -type d -name '2*' | wc -l)
  if [ "$total" -gt "$keep" ]; then
    find "$out_root" -mindepth 1 -maxdepth 1 -type d -name '2*' | sed 's#.*/##' | sort | head -n "$((total - keep))" \
      | while read -r old; do rm -rf -- "${out_root:?}/$old"; done
  fi
}

: "${DATABASE_URL:?the backup service needs DATABASE_URL}"
case "${1:-once}" in
  once) take_set || { alert backup.failed "Tsunagu backup failed; see the backup service log" '"reason":"a step exited non-zero"'; exit 1; } ;;
  loop)
    while :; do
      take_set || alert backup.failed "Tsunagu backup failed; see the backup service log" '"reason":"a step exited non-zero"'
      sleep "$interval"
    done
    ;;
  *) echo "usage: backup.sh [once|loop]" >&2; exit 64 ;;
esac
