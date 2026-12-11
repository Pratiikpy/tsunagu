# Tsunagu operations runbook

For the deployment in this folder (`docker-compose.yml`). Every command runs in `deploy/` on the server. Read the section before you need it.

The one rule that outranks everything here: **never run the hub from channel state older than what it last signed.** A stale store can broadcast a revoked commitment, and the counterparty's watchtower then takes the hub's side of that channel. Restore keys freely; restore a store only through fnn's `--restore`, which marks every channel at risk as `Stale`, and then close those channels, never resume them.

## Contents

1. Health and alerts
2. Backups
3. Restore the database and media
4. Hub disaster recovery
5. Upgrading fnn
6. Disk full
7. Hub down
8. Database down
9. Worker down
10. Key rotation
11. Refill the hub
12. Restore drills

## 1. Health and alerts

- `docker compose ps`: `db`, `hub`, `web` and `worker` should read `healthy`.
- `curl -s http://127.0.0.1:3000/api/ready | jq` on the server: which of `database`, `hub`, `chain`, `worker` is failing, and why. Through the public URL it says only which is failing, never why.
- `docker compose logs --since 30m <service> | grep '"level":"error"'`: the events behind an alert.
- Alerts reach `ALERT_WEBHOOK_URL` (Slack or Discord style) and `SENTRY_DSN` when set. The events and what to do:

| Event | From | Meaning | Section |
|---|---|---|---|
| `hub.health` | worker | The hub didn't answer, or the CKB tip is over 10 minutes old | 7 |
| `hub.funds`, `hub.token-funds`, `hub.wbtc-funds` | worker | The hub can fund fewer new pockets than the threshold | 11 |
| `reconcile_failed`, `evict_failed` | worker | A payment or a pocket runtime could not be brought up to date with the hub | 7 |
| `request_error` | web | A page or API route threw | Read the log line's `route` and `message` |
| `settings_missing`, `settings_invalid` | web, worker | A setting is missing or malformed; the process exits | `deploy/README.md`, "Settings" |
| `hub.disk` | hub-prune | The hub's disk is at or over `HUB_DISK_ALERT_PCT` | 6 |
| `backup.failed`, `backup.hub_missing`, `backup.hub_incomplete` | backup | A backup set was not taken, or has no hub checkpoint | 2 |
| `db_idle_connection_lost` | web, worker | A pooled connection dropped; reported, not fatal | 8 if repeated |

## 2. Backups

The `backup` service takes a set every `BACKUP_INTERVAL_S` (an hour) into `BACKUP_DIR` (`deploy/backups/<UTC time>/`) and keeps `BACKUP_KEEP` (48). A set is written to `.partial-<time>/` and renamed only when complete:

| File | What | Consistent because |
|---|---|---|
| `db.dump` | `pg_dump --format=custom` | One transaction snapshot |
| `media.tar.gz` | The `media` volume | Files are written once and never changed |
| `oracle.tar.gz` | The `oracle` volume | The oracle replaces its state by an atomic rename under a lock |
| `hub.tar.gz` | The newest fnn checkpoint at least 2 minutes old: `db/` (a RocksDB checkpoint), `sk`, `key` (encrypted with `FIBER_SECRET_KEY_PASSWORD`), `tenants/<id>/sk` | RocksDB checkpoints are point-in-time; the 2-minute rule waits for fnn to finish copying the keys beside it |
| `hub-checkpoint-millis` | The checkpoint's time | |
| `SHA256SUMS` | Checksums of the above | `sha256sum -c SHA256SUMS` |

Take one now: `docker compose run --rm --entrypoint sh backup /opt/tsunagu/backup.sh once`.

**Off the server.** The sets sit on the same disk as the data. Copy them off with the host's cron, for example rclone to any remote (`rclone config` once):

```cron
15 * * * * rclone copy /srv/tsunagu/deploy/backups remote:tsunagu-backups --min-age 1m --exclude '.partial-*/**' && rclone delete remote:tsunagu-backups --min-age 30d
```

Also, once, off the server and away from the backups: `deploy/.env` (in a password manager). Without `FIBER_SECRET_KEY_PASSWORD` the hub keys in every backup are unreadable; without `TSUNAGU_ORACLE_SECRET` the oracle state is; without `TOKEN_KEY` every stored pocket token is.

**What the backups are not.** `hub.tar.gz` is up to an hour old and the hub signs new states every payment. It is for recovering keys and closing channels after the server is lost (section 4), never for resuming.

## 3. Restore the database and media

On the same server after a bad migration or a deleted table, or on a new server after loss (do section 4 first for the hub).

```sh
docker compose stop web worker backup
set=backups/20261211T040000Z            # the set to restore
(cd "$set" && sha256sum -c SHA256SUMS)
# Database: replace the schema with the dump.
docker compose exec -T db psql -U tsunagu -d tsunagu -c 'drop schema public cascade; create schema public;'
docker compose exec -T db pg_restore -U tsunagu -d tsunagu --no-owner < "$set/db.dump"
# Media and oracle: into the volumes, as the app user (uid 10001).
docker compose run --rm --no-deps -v "$PWD/$set:/restore:ro" --entrypoint sh web -c \
  'cd /data/media && tar -xzf /restore/media.tar.gz && cd /data/oracle && tar -xzf /restore/oracle.tar.gz'
docker compose run --rm migrate          # brings an older dump up to the current schema
docker compose up -d web worker backup
```

Then check: `/api/ready` is ready; a creator page shows its pictures; an unlock opens. Payments made after the dump are still in the hub: the worker's reconcile re-reads every open request from the hub within a minute, but a request created after the dump is gone from the database and its payer sees it as unknown. Say so to anyone who paid in that window.

## 4. Hub disaster recovery

**Case A, the server is fine and the hub container is merely broken:** don't restore anything. Fix and restart the container; the store on the `hub` volume is current.

**Case B, the `hub` volume is lost or corrupt.** The newest state is gone, so:

1. Restore from the newest `hub.tar.gz` with fnn's own restore, which copies the keys back and marks every channel whose state may be stale as `Stale`:

   ```sh
   docker compose stop hub hub-prune web worker
   set=backups/<newest>; cp=$(cat "$set/hub-checkpoint-millis")
   docker compose run --rm --no-deps -v "$PWD/$set:/restore:ro" --entrypoint sh hub -c \
     "mkdir -p /tmp/r && tar -xzf /restore/hub.tar.gz -C /tmp/r && \
      fnn -c /etc/fiber/config.yml -d /data --restore /tmp/r/$cp"
   ```

   fnn refuses if a store is open, and moves an existing store aside as `store.bak.<millis>` rather than deleting it.
2. Start the hub, then list what came back: `docker compose up -d hub`, and call `list_channels` (as in `setup.sh`, with the operator token) and `lsp_list_tenants`.
3. Every channel that is not `Stale` may be resumed. Every `Stale` channel must be closed: ask the counterparty (each pocket's own key in the browser) to close cooperatively, or wait for the counterparty's close. Never force-close a `Stale` channel from this node.
4. Start the rest: `docker compose up -d`.

If no backup is usable, the hub's funds in channels are recovered by the pockets: each pocket holds its own keys and can close and settle to its owner's CKB address (docs/SECURITY.md, recovery kits). The hub's on-chain wallet is recovered from `HUB_CKB_PRIVATE_KEY` in `deploy/.env`.

## 5. Upgrading fnn

A new fnn release may migrate the store. On start it prints "Database migration required … Continue? [y/N]" and waits on stdin (`fiber-bin/src/main.rs`, `cli_confirm`). The hub container reads stdin from `/dev/null`, so a normal start answers "no" at once and exits with that message in `docker compose logs hub`; it never hangs on a prompt and never migrates by itself. `restart: unless-stopped` then retries with Docker's growing back-off, and `/api/ready` reports the hub down. To upgrade:

1. Read the release notes. If the migration "contains breaking changes", close channels first as the notes say.
2. Take a fresh backup: `docker compose run --rm --entrypoint sh backup /opt/tsunagu/backup.sh once`.
3. Change `FNN_VERSION` and `FNN_SHA256` together in `hub/Dockerfile` (the checksum of the release's `-x86_64-linux-portable.tar.gz`), and compare the release's `config/testnet/config.yml` with `hub/config.testnet.yml`.
4. `docker compose build hub`
5. `docker compose stop hub hub-prune`
6. Check the store first: `docker compose run --rm hub validate` (fnn `--check-validate`; prints `db validate success`).
7. Migrate interactively: `docker compose run --rm -it hub migrate`. The entrypoint copies `fiber/store` to `/data/pre-migrate-<time>`, answers the prompt with `y` and runs the hub in the foreground. When the log shows the node started, stop it with Ctrl-C.
8. `docker compose up -d hub hub-prune`, check `docker compose ps` reads healthy and `/api/ready` is ready.
9. After a few days without trouble, delete the copy: `docker compose run --rm --entrypoint sh hub -c 'rm -rf /data/pre-migrate-*'`. Rolling back to it is only safe if the hub signed nothing since the migration.

## 6. Disk full

The hub's store, its checkpoints and the backups are what grow.

1. `df -h /var/lib/docker` and `docker system df -v`.
2. Hub checkpoints: `docker compose logs --tail 5 hub-prune` should show `removed`/`kept`. Lower `HUB_BACKUP_KEEP` (not under 2) and run once: `docker compose run --rm --entrypoint hub-prune-backups hub-prune once`. A store migration copy (`/data/pre-migrate-*`) is the next largest.
3. Backups: lower `BACKUP_KEEP`, after making sure the off-box copy is current.
4. Logs: rotation caps each container at 250 MB. Old images: `docker image prune`.
5. Never delete anything under `hub` other than `fiber/backups/<millis>` and `pre-migrate-*`: the store, `sk`, `ckb` and `lsp/tenants` are the hub's money.

If fnn already failed to write (`docker compose logs hub` shows I/O errors), stop the hub, free space, then start it and check its channels (section 4, step 2). With `store_sync_writes: true` every acknowledged write is on disk.

## 7. Hub down

1. `docker compose ps hub` and `docker compose logs --tail 100 hub`.
2. "Database migration required": section 5. Missing setting: the entrypoint names it.
3. The hub answers but `chain` fails in `/api/ready`: the CKB node is stalled or rate-limiting. Point `CKB_RPC_URL` (and so the hub) at another node (`deploy/README.md`, "CKB node") and `docker compose up -d`.
4. Otherwise `docker compose restart hub`. Its channels and the pockets' runtimes come back from the store; a payment in flight is retried or failed by fnn, and the worker reconciles every open request within a minute.
5. While it is down, pages still serve; payments fail with an error the payer can retry. Nothing is lost: money moves only when the hub co-signs.

## 8. Database down

1. `docker compose ps db`, `docker compose logs --tail 100 db`, disk space (section 6).
2. `docker compose restart db`. The web app answers 500 while it is down and recovers on its own; the worker logs and carries on (`pool.on("error")`).
3. Corruption: section 3 from the newest set. Money truth is in the hub, so payments made since the dump are found again by reconcile only if their request rows exist.

## 9. Worker down

`/api/ready` reads `degraded` with `worker` failing, and the worker container is `unhealthy`. `docker compose logs --tail 100 worker`, then `docker compose restart worker`. While it is down: payments still work, but held payments are not reconciled, idle pocket runtimes are not put to sleep, notifications are not sent and fund alerts are silent. Jobs are idempotent, so a restart only repeats harmless work.

## 10. Key rotation

| Key | How | Effect |
|---|---|---|
| `LSP_OPERATOR_TOKEN` | Mint a new token with the same rights: run `mint-operator-token.mjs` as `setup.sh` does, but with the existing `HUB_BISCUIT_PRIVATE_KEY`; put it in `.env`; `docker compose up -d hub web worker` | The old token stays valid until the biscuit key changes (biscuits are not revocable one by one) |
| `HUB_BISCUIT_PUBLIC_KEY` / `_PRIVATE_KEY` | Make a new pair and a new operator token (`setup.sh` steps), update `.env`, `docker compose up -d hub web worker` | Every token signed by the old key stops working, and so may every pocket's tenant token. Whether the app re-issues tenant tokens by itself afterwards is NOT VERIFIED: try it on a staging hub first. Do it when the private key may have leaked |
| `POSTGRES_PASSWORD` | `docker compose exec db psql -U tsunagu -c "alter user tsunagu password '<new>'"`, update `.env`, `docker compose up -d` | Brief reconnect |
| `ALERT_WEBHOOK_URL`, `SENTRY_DSN` | Update `.env`, `docker compose up -d web worker hub-prune backup` | |
| `TOKEN_KEY` | Not rotatable in place: every stored tenant token is encrypted with it. A rotation needs a re-encryption job (not built) | |
| `TSUNAGU_ORACLE_SECRET` | Not rotatable in place: it seals the oracle state that holds the nonces already committed to open orders | |
| `FIBER_SECRET_KEY_PASSWORD`, `HUB_CKB_PRIVATE_KEY` | Not rotatable for a running hub: the node identity and funding key are its channels. Moving funds to a new hub means closing every channel | |

After any rotation, `/api/ready` must read ready, and the new value must be in the password manager.

## 11. Refill the hub

On `hub.funds`: fund the hub's address (`HUB_CKB_ADDRESS` in `.env`) from the faucet, then split into coins: `HUB_FUNDING_KEY=0x… node apps/web/scripts/hub-split-cells.mjs <count> 1010`. On `hub.token-funds`: the hub's wallet needs RUSD; there is no testnet faucet for it. Liquidity knobs: `deploy/README.md`, "Hub liquidity".

## 12. Restore drills

Run a drill after every change to this deploy and at least monthly; record the date, the set used and the outcome.

- **Database and media:** on a scratch VM, `setup.sh` a fresh deploy, then section 3 with the newest off-box set. Pass: the app serves the same creator pages, pictures and unlocks.
- **Hub:** copy the newest `hub.tar.gz` to a scratch machine, restore it into a scratch folder with `fnn --restore`, start that node with no network (`unshare -rn`) and a read-only CKB connection, and call `list_channels`. Never start a restored copy of a live hub where it can reach peers: two nodes with one identity would fight over its channels.

| Date | Drill | Result |
|---|---|---|
| 11 Dec 2026 | Hub: the dev testnet hub's newest checkpoint (2 min settled), tar.gz and checksum round trip, `fnn --restore` into a scratch folder, `--check-validate`, then started in `unshare -rn` with CKB reads through a bridge that refused every write | Pass: `db validate success`; the node answered with the live hub's node id; `list_channels` 136 (115 Stale, 21 Closed); `lsp_list_tenants` 146, matching the 146 tenant keys in the checkpoint. Scratch copies deleted afterwards |
| | Database and media on a scratch VM | Not yet run |
