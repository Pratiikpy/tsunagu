# Deploying Tsunagu

Seven containers on one Linux server: Postgres, the Fiber hub (the official `fnn` v0.11.0-rc2 release with the hosted LSP, SHA-256 checked), the web app, its job worker, the hub's checkpoint pruner (`hub-prune`) and the backup job (`backup`). A one-shot `migrate` container applies the database schema before the app starts.

Day-two operations (backups, restore, upgrading fnn, a full disk, outages, key rotation) are in [RUNBOOK.md](RUNBOOK.md). What is left before inviting the public is in [GO-LIVE.md](GO-LIVE.md).

## What you need

- A Linux server with Docker Engine and the Compose plugin, and a domain pointing at it. Sizing is below.
- An HTTPS reverse proxy for that domain (Caddy, nginx). Passkeys and Web Push only work over https.
- Port 8228/tcp open to the internet: the hub's peer-to-peer port. Nothing else is published publicly; the app listens on `127.0.0.1:3000` for the proxy, and the hub's RPC stays inside the compose network.
- Somewhere off the server for backups (any rclone or restic target).

## Steps

```sh
cd deploy
./setup.sh https://tsunagu.example.com
```

`setup.sh` builds the images and makes every secret fresh, then writes them to `deploy/.env` with mode 600:

- the database password;
- the key that encrypts tenant tokens at rest;
- the oracle secret;
- the hub's CKB funding key and its password;
- the hub's RPC signing key pair and an operator token;
- VAPID keys for Web Push.

It then starts the hub, records its node id and prints the hub's testnet address. The operator token is limited to what the app calls (channels, invoices, payments, the hosted LSP, node info, peers, the watchtower). It has no dev, profiling or backup rights.

1. Fund the hub's address with testnet CKB from the [faucet](https://faucet.nervos.org). The hub reserves one coin per pocket it opens, so split the balance into many coins with `apps/web/scripts/hub-split-cells.mjs` (usage is in the header of that script: `HUB_FUNDING_KEY=0x… node scripts/hub-split-cells.mjs 30 1010`, which makes 30 coins of 1,010 CKB). Each coin must cover the hub's contribution to a pocket (1,000 CKB by default) plus 10 CKB for fees. How much to fund is under "Hub liquidity" below.
2. `docker compose up -d`, then `docker compose ps`: every long-running service should read `healthy` within two minutes (`hub-prune` and `backup` have no healthcheck; read their logs).
3. Point the proxy at `127.0.0.1:3000`. Caddy example:

   ```
   tsunagu.example.com {
     header Strict-Transport-Security "max-age=31536000; includeSubDomains"
     reverse_proxy 127.0.0.1:3000 {
       # Hold requests for up to 30 s while the web container is replaced during an update.
       lb_try_duration 30s
     }
   }
   ```

   Caddy gets the certificate itself. The app sets the other security headers on every response (Content-Security-Policy with a per-request nonce, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy); HSTS belongs to the proxy, which is what terminates TLS.

   Use one proxy in front of the app, and have it pass the visitor's address in `X-Forwarded-For` (Caddy and nginx both do). The app rate-limits per visitor using the last address in that header, which is the one your proxy adds; with a second proxy or a CDN in front, rate limits would see that proxy instead.

   `docker-compose.yml` sets `TRUST_PROXY_HEADERS: "true"` for this. Keep it: without it every visitor and every app is one client, so one busy app uses up the apps API's unpaid-quote limit (3 open quotes per client per creator) for all the others, every Lightning payer shares one limit of 3 open invoices, and everyone shares each rate limit. The web app logs `trust_proxy_headers_unset` at start when `RP_ORIGIN` is https and the setting is off.
4. Check from outside: `curl -sI https://tsunagu.example.com/ | grep -iE 'strict-transport|content-security|x-frame|nosniff|referrer'` lists all five, and `curl -s https://tsunagu.example.com/api/ready` reads `"status":"ready"`.
5. Point an uptime monitor at `https://tsunagu.example.com/api/ready?strict=1` and set `ALERT_WEBHOOK_URL` (below) so failures reach a person.

## Health and alerts

| Endpoint or check | What it proves |
|---|---|
| `GET /api/health` | The web process is up. Touches nothing else. |
| `GET /api/ready` | The database, the hub (`node_info` with the operator token, and the node id matches `LSP_NODE_ID`) and the CKB node (tip under 10 minutes old) each answer within 2 s. The worker's heartbeat is reported too. `200` ready or degraded (only the worker is behind), `503` not ready; `?strict=1` makes degraded a `503`. Results are cached for 5 s, so polling it cannot load the hub. No secrets in the answer. |
| `web` healthcheck | `/api/ready` answers 200. |
| `worker` healthcheck | Its heartbeat file was written in the last 2 minutes and a job finished in the last 5. |
| `hub` healthcheck | An authorised `node_info` call inside the container returns a result. `web` and `worker` start only once it passes. |
| `db` healthcheck | `pg_isready`. |

Every service logs JSON lines to stderr, rotated by Docker at 5 × 50 MB. Error events (`hub.health`, `hub.funds`, `hub.token-funds`, `hub.wbtc-funds`, `reconcile_failed`, `request_error`, `hub.disk`, `backup.failed`, …) also go to:

- `ALERT_WEBHOOK_URL`, when set: a JSON POST with `text` (Slack incoming webhooks) and `content` (Discord webhooks) holding a one-line summary, plus `event`, `level`, `service` and `detail`. One message per event per `ALERT_COOLDOWN_MS` (15 minutes by default) per process. Values whose key looks secret are masked.
- `SENTRY_DSN`, when set: a Sentry event per error (the web app's server errors arrive through Next.js's `onRequestError`). Off by default.

## Keep `deploy/.env`, the volumes and the backups safe

`deploy/.env` holds the hub's funding key. Keep a copy in a password manager: losing it loses the hub's funds, and anyone holding it can spend them. It is git-ignored; never commit it.

The volumes:

| Volume | Holds | Backed up by |
|---|---|---|
| `db` | Postgres | `backup`: `pg_dump` every hour |
| `hub` | The hub's node key (`fiber/sk`), its encrypted funding key (`ckb/key`), the store with every channel, every hosted pocket's key (`lsp/tenants/<id>/sk`) and fnn's own checkpoints (`fiber/backups/`) | `backup`: the newest finished checkpoint every hour. `hub-prune` keeps fnn's checkpoints to the newest 20 |
| `media` | Encrypted unlock files and page pictures | `backup`: every hour |
| `oracle` | The oracle's sealed state (opened with `TSUNAGU_ORACLE_SECRET`); it signs group-order fills (ADR-5) | `backup`: every hour |
| `run` | The worker's heartbeat file | Nothing to back up |

The `backup` service writes complete, checksummed sets to `BACKUP_DIR` (default `deploy/backups/`, git-ignored; each set is readable by root only) and keeps the newest `BACKUP_KEEP`. That folder is on the same disk, so copy it off the server: the runbook gives a cron line for rclone. A hub checkpoint is for disaster recovery only and is never put back as a running hub without fnn's `--restore` (which marks channels at risk as Stale): see RUNBOOK, "Hub disaster recovery".

## Updating

Build first, while the running version keeps serving, then swap:

```sh
git pull
docker compose build                      # the app and hub images; nothing restarts yet
docker compose run --rm migrate           # new schema migrations; read them first: the old app keeps serving only if they are additive
docker compose up -d --no-deps --wait web worker
```

`--wait` returns once the new containers are healthy. The web container is replaced in place on `127.0.0.1:3000`, so for the few seconds it starts, Caddy's `lb_try_duration` holds requests instead of answering 502. A payment the browser is making continues: the pocket's money moves in the browser and the hub, not in the web container. Building on the server needs about 4 GB of RAM and several minutes; to keep the server free of that, build in CI, push `tsunagu-app` and `tsunagu-hub` to a registry, set `image:` to the registry names, and `docker compose pull` instead of `build`. Upgrading the hub (`fnn`) is different: see RUNBOOK, "Upgrading fnn".

## CKB node

The app, the worker and the hub read the chain from `CKB_RPC_URL`, by default `https://testnet.ckbapp.dev/`, a public node with unknown rate limits. The hub depends on it to watch for channel closings, so a stalled public node stalls the hub's watchtower (the worker logs `hub.health` when the tip is over 10 minutes old, and `/api/ready` reports `chain`).

To use your own node, run a CKB testnet node with its indexer enabled (the `Indexer` RPC module) on the same Docker network or host, and set `CKB_RPC_URL=http://<host>:8114` in `.env`. Compose hands the same URL to the hub as `HUB_CKB_RPC_URL`; set that separately only if the hub should use a different node. A testnet node needs about 4 GB of RAM and tens of GB of SSD (exact size NOT VERIFIED).

## Sizing and cost

| Resource | Per unit | Notes |
|---|---|---|
| Server | 4 vCPU, 8 GB RAM, 80 GB SSD | More disk with your own CKB node |
| Postgres | about 92 MB per 1,000 users | Measured on the dev database |
| Hub store | about 200 KB per channel | 297 MB at 1,450 channels on the dev hub |
| Hub checkpoints | about 10 to 50 MB each, up to one a minute | `hub-prune` keeps 20 |
| Backups | one set an hour, 48 kept | About the database plus one checkpoint plus media, per set |
| Web | about 230 MB RAM | One process; rate limits live in it, so keep one replica |

Monthly cost, at list prices (NOT VERIFIED today): a 4 vCPU / 8 GB VM is roughly €8 to €50 depending on the provider (Hetzner CX32/CPX31 at the low end, DigitalOcean at the high end), off-site backup storage is cents to a few euros, and a domain is about $10 to $30 a year.

## Hub liquidity

Liquidity, not CPU, is what runs out first. The hub's auto-accept is off (`HUB_AUTO_ACCEPT_SHANNONS=0`); the app accepts each pocket's opening with a contribution that fits the pocket (ADR-156): a creator's pocket or helper gets twice its funding, at most `HUB_POCKET_CREATOR_MAX_CKB` (1,000 CKB), a fan's pocket at most its own funding, at most `HUB_POCKET_FAN_MAX_CKB` (200 CKB). Opening one needs a separate coin of that plus 10 CKB, so 100 creator pockets need about 101,000 CKB and several people opening at once need that many coins. The knobs:

| Setting | Effect |
|---|---|
| `HUB_ACCEPTS_CKB_OPENINGS`, `HUB_POCKET_CREATOR_MAX_CKB`, `HUB_POCKET_FAN_MAX_CKB` | The app accepts CKB openings by role, up to these amounts (ADR-156). Lower them to serve more pockets from the same funds |
| `HUB_AUTO_ACCEPT_SHANNONS` | 0 keeps the hub's own auto-accept off so the app decides. A non-zero value makes the hub put that fixed amount into every opening instead (set `HUB_ACCEPTS_CKB_OPENINGS=false` then) |
| `HUB_POCKET_TOKEN_CONTRIBUTION`, `HUB_POCKET_WBTC_CONTRIBUTION` | The same for RUSD and wBTC channels |
| `HUB_MIN_FUNDS_CKB`, `HUB_MIN_COINS`, `HUB_MIN_TOKEN_POCKETS` | When the worker raises `hub.funds` / `hub.token-funds` |
| `lsp.max_watch_channels`, `lsp.max_watch_preimages` (`hub/config.testnet.yml`, or `LSP_MAX_WATCH_CHANNELS` / `LSP_MAX_WATCH_PREIMAGES`) | How many pocket channels and held-payment secrets the hub's watchtower may keep for all tenants: 200,000 and 800,000 here. Entries leave only when a channel closes, so this is the hub's ceiling on pockets ever opened, not on pockets open now; rc2's defaults (4,096 / 16,384) refuse every new pocket once reached. Per tenant: 64 channels and 256 secrets (rc2 defaults) |
| `TENANT_IDLE_MS` | How soon an idle pocket's runtime is put to sleep (memory, not funds) |
| `hub-split-cells.mjs` | Splits the hub's balance into coins of the right size |

## Settings

Every variable the code reads is listed here, grouped by who sets it. `docker compose` builds the container environment from the `x-app-env` block of `docker-compose.yml`, so a variable that block does not pass on never reaches the app or the worker, whatever `.env` says. Every variable below that the app or worker reads is passed on.

### Written by `setup.sh` into `deploy/.env` (leave them alone)

| Variable | Used by | Meaning |
|---|---|---|
| `RP_ORIGIN` | web, worker | The public https address of the app. Passkeys are bound to it, and it decides whether session cookies are `Secure` |
| `RP_ID` | web | The origin's host name (the WebAuthn relying party id) |
| `POSTGRES_PASSWORD` | db, web, worker, backup | Database password; also builds `DATABASE_URL` |
| `TOKEN_KEY` | web, worker | 32 random bytes, hex. Encrypts each pocket's hub token at rest. Losing it makes every stored token unreadable |
| `TSUNAGU_ORACLE_SECRET` | web | Seals the oracle's signing state in the `oracle` volume |
| `FIBER_SECRET_KEY_PASSWORD` | hub | Password for the hub's node key |
| `HUB_CKB_PRIVATE_KEY`, `HUB_CKB_ADDRESS` | hub | The hub's funding key and its testnet address |
| `HUB_BISCUIT_PUBLIC_KEY`, `HUB_BISCUIT_PRIVATE_KEY` | hub | The hub's RPC signing key pair |
| `LSP_OPERATOR_TOKEN` | web, worker, hub healthcheck | The least-privilege operator token the app calls the hub with |
| `LSP_NODE_ID` | web | The hub's node id, recorded after its first start; `/api/ready` checks the hub answering is this one |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | web, worker | Web Push keys; the subject defaults to `RP_ORIGIN`. Without both keys, notifications are off |

### Optional, in `deploy/.env`

| Setting | Default | Meaning |
|---|---|---|
| `APP_PORT` | 3000 | Local port the proxy forwards to |
| `HUB_P2P_PORT` | 8228 | Public peer-to-peer port of the hub |
| `CKB_RPC_URL` | `https://testnet.ckbapp.dev/` | CKB node the app, the worker and the hub read the chain from (see "CKB node") |
| `HUB_CKB_RPC_URL` | `CKB_RPC_URL` | A different CKB node for the hub only |
| `PLATFORM_FEE_BP` | 100 | Platform fee in basis points (1%), shown to payers and quoted to apps. Tsunagu collects it as the hub's routing fee |
| `HUB_AUTO_ACCEPT_SHANNONS` | 0 | The hub's own auto-accept amount; 0 turns it off so the app accepts each opening by role (ADR-156). Read by the hub, and by the worker to size its coin alert (at 0 it uses the creator maximum) |
| `HUB_ACCEPTS_CKB_OPENINGS` | true | The app accepts each pocket's CKB opening with `accept_channel` and a contribution by role (`apps/web/lib/ckb-accept.ts`). Read by the web app |
| `HUB_POCKET_CREATOR_MAX_CKB` | 1000 | The most the hub adds to a creator's pocket or helper (twice its funding, up to this). Read by the web app and the worker |
| `HUB_POCKET_FAN_MAX_CKB` | 200 | The most the hub adds to a fan's pocket (its own funding, up to this). Read by the web app |
| `HUB_POCKET_CONTRIBUTION_CKB` | follows `HUB_AUTO_ACCEPT_SHANNONS`, else the creator maximum | What the worker assumes the hub adds to each pocket, in CKB, to size a usable coin (this plus 10 CKB). Set it only if it should differ |
| `HUB_POCKET_TOKEN_CONTRIBUTION` | 10000000000 | RUSD base units (8 decimals) the hub adds to each pocket's RUSD channel (100 RUSD): what a pocket can receive in RUSD. The hub's wallet must hold RUSD for this; if it runs out, new RUSD pockets open send-only and the app logs `token_opening_contribution_failed`. Fiber auto-accepts token channels with nothing on the hub's side, so `hub/config.testnet.yml` turns RUSD auto-accept off and the app accepts each opening itself (ADR-24). Read by the web app (to accept) and the worker (to alert) |
| `HUB_MIN_FUNDS_CKB` | 10000 | The worker logs `hub.funds` when the hub's spendable CKB falls under this |
| `HUB_MIN_COINS` | 5 | ...or when fewer coins than this are big enough to fund a pocket |
| `HUB_MIN_TOKEN_POCKETS` | 10 | The worker logs `hub.token-funds` when the hub's RUSD would fund fewer pockets than this |
| `TENANT_IDLE_MS` | 600000 | How long a pocket must be idle before the worker puts its hub runtime to sleep |
| `QA_WALLET_KEYS` | empty | Funded testnet keys handed to QA testers as a test wallet; leave empty for real users |
| `OPERATOR_USER_IDS` | empty | Comma-separated user ids (from `users.id`) that may open `/home/operator`, the Tsunagu-wide traction page. Everyone else, signed in or not, gets the ordinary 404. Empty: nobody |
| `QA_TEST_WALLETS_PUBLIC` | empty | Set to `1` only for a hosted QA round: without it the test wallet stays off on an https site, because anyone signing in would get a funded key |

### Operations, in `deploy/.env`

| Setting | Default | Meaning |
|---|---|---|
| `ALERT_WEBHOOK_URL` | empty (off) | Where error events from web, worker, `hub-prune` and `backup` are POSTed (see "Health and alerts") |
| `ALERT_COOLDOWN_MS` | 900000 | The same event is sent at most once per this many ms per process |
| `SENTRY_DSN` | empty (off) | Sentry project DSN for web and worker errors |
| `SENTRY_ENVIRONMENT` | `testnet` | The environment Sentry files events under |
| `HUB_BACKUP_KEEP` | 20 | fnn checkpoints `hub-prune` keeps (at least 2) |
| `HUB_PRUNE_INTERVAL_S` | 1800 | How often `hub-prune` runs |
| `HUB_DISK_ALERT_PCT` | 70 | `hub-prune` raises `hub.disk` at or above this disk use |
| `BACKUP_DIR` | `./backups` | Host folder for backup sets (relative to `deploy/`) |
| `BACKUP_INTERVAL_S` | 3600 | How often `backup` takes a set |
| `BACKUP_KEEP` | 48 | Backup sets kept on the server |

### Limits, in `deploy/.env`

Each falls back to its default when empty or not a whole number.

| Setting | Default | Meaning |
|---|---|---|
| `HUB_CONTRIBUTIONS_PER_DAY` | 40 | Pocket channels the hub funds per day, across everyone (ADR-121). A crowd of new accounts can use up a day's budget; new pockets then open without receiving room until the next day |
| `KEEPSAKE_CLUSTERS_PER_DAY` | 20 | New creator clusters the keepsake issuer makes per day off the dev chain (ADR-215) |
| `MEDIA_QUOTA_BYTES` | 2 GiB | Encrypted media one creator may keep (ADR-126) |
| `DB_POOL_MAX` | 10 | Database connections per process (ADR-200) |
| `DB_STATEMENT_TIMEOUT_MS` | 30000 | A statement running longer is cancelled; waiting on a lock counts |
| `DB_IDLE_IN_TRANSACTION_MS` | 60000 | A transaction left idle longer is ended by Postgres |
| `DB_CONNECT_TIMEOUT_MS` | 10000 | Waiting longer for a connection fails instead of hanging |

### Email, in `deploy/.env` (off unless both are set)

| Setting | Meaning |
|---|---|
| `SMTP_URL` | `smtp://user:pass@host:587` (STARTTLS, required unless the URL ends `?tls=off`) or `smtps://user:pass@host:465`. People can then add an email address, proven by a 6-digit code, and receive money notices by email (ADR-196) |
| `EMAIL_FROM` | The sender, e.g. `Tsunagu <hello@example.com>` |

### Lightning, wBTC and keepsakes (off in this deploy)

`docker-compose.yml` passes these on but runs no CCH or LND node and sets no issuer key, so Lightning, wBTC pockets and keepsakes stay off on testnet by design (ADR-104, ADR-106). To turn Lightning on, run a Fiber node with the `cch` service next to LND and set `CCH_RPC_URL`.

| Variable | Default | Meaning |
|---|---|---|
| `CCH_RPC_URL` | empty (Lightning off) | The CCH node's RPC |
| `CCH_RPC_TOKEN` | empty | Its bearer token, when the node requires one |
| `CCH_MIN_INVOICE_EXPIRY_S` | 21600 | The node's `min_outgoing_invoice_expiry_delta_seconds` |
| `LIGHTNING_TTL_S` | one hour | How long a Lightning request stays payable; must exceed the minimum above by the margin in `@tsunagu/core` |
| `CCH_MAX_BASE_FEE_SATS`, `CCH_MAX_FEE_RATE_PPM` | 100, 3000 | The most the CCH may charge; a costlier order is refused before the fan sees it |
| `CCH_BASE_FEE_SATS`, `CCH_FEE_RATE_PPM` | 100, 3000 | The fee the CCH node actually runs with, used to estimate each Lightning fee (ADR-112) |
| `WBTC_TYPE_SCRIPT` | empty (off) | The wBTC token's type script as JSON; ignored on mainnet |
| `HUB_POCKET_WBTC_CONTRIBUTION` | 0 | wBTC base units (sats) the hub adds to each pocket's wBTC channel |
| `KEEPSAKE_ISSUER_KEY` | empty (off) | The keepsake issuer's CKB key (32 bytes hex) |
| `KEEPSAKE_ISSUER_KEY_FILE` | empty | ...or a file holding it, relative to the app's working folder |
| `KEEPSAKE_SPORE_CELL_DEP`, `KEEPSAKE_CLUSTER_CELL_DEP` | empty | Dev chain only: `<tx hash>:<index>` of its Spore and Cluster code cells (testnet uses the public deployment) |

### Fixed by `docker-compose.yml` and the Dockerfile (edit the file to change them)

| Variable | Value | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgres://tsunagu:…@db:5432/tsunagu` | Built from `POSTGRES_PASSWORD` |
| `HUB_RPC_URL` | `http://hub:8227` | The hub's RPC, reachable only inside the compose network |
| `CKB_NETWORK` | `testnet` | Network the wallet, invoices and RUSD script are chosen for. Not read from `.env` |
| `DEV_CHAIN` | `false` | Must stay false: true switches on the dev-chain funder and test paths |
| `TRUST_PROXY_HEADERS` | `true` | Rate limits and the apps API's per-client quote limit read the visitor's address from `X-Forwarded-For`; set it only behind a proxy you control. Without it every app counts as one client (the app warns at start) |
| `WORKER_HEARTBEAT_FILE` | `/data/run/worker-heartbeat.json` | Written by the worker, read by `/api/ready` and the worker healthcheck (the shared `run` volume) |
| `TSUNAGU_BASE_URL` | `RP_ORIGIN` | Passed through, but only the Playwright config reads it; the app does not |
| `ORACLE_BIN`, `ORACLE_STATE` | `/usr/local/bin/tsunagu-oracle`, `/data/oracle/state` | The oracle binary and its state (Dockerfile; the web app refuses to start without them) |
| `MEDIA_DIR` | `/data/media` | Where encrypted unlock files and page pictures are stored (Dockerfile; the `media` volume) |

### Checked at start

The web app exits with `settings_missing` naming each missing required setting (`lib/server.ts` `REQUIRED_SETTINGS`). The worker exits with `settings_invalid` when one of `DATABASE_URL`, `HUB_RPC_URL`, `LSP_OPERATOR_TOKEN`, `CKB_RPC_URL`, `TOKEN_KEY` is missing, when a numeric setting above is not a whole number, or when a token script is not JSON (`apps/worker/src/settings.ts`). The hub's entrypoint stops with the name of any missing key.

### Development and test only (never set in a deployment)

| Variable | Meaning |
|---|---|
| `DEV_CHAIN`, `DEV_FIXTURE_RPC_URL`, `DEV_FIXTURE_FUNDING_KEY` | The dev chain's funder, used to fill pockets and test wallets without a faucet |
| `DEV_KEEPSAKE_FUNDER_KEY` | Tops up the keepsake issuer on the dev chain |
| `EMAIL_TRANSPORT=dev` | Writes every email to the `email_outbox` table instead of sending it; ignored on an https origin (ADR-214) |
| `CONTRACTS_DIR` | Fiber's deployed contract binaries, served to the pocket on a dev chain |
| `RUSD_TYPE_SCRIPT` | The dev chain's own test token as JSON, used as RUSD. The web app reads it only when `DEV_CHAIN=true`; the worker reads it whatever `DEV_CHAIN` is |
| `NEXT_DIST_DIR` | A second Next.js build folder, so a QA copy runs while another is rebuilt |
| `HUB_FUNDING_KEY` | Read by `apps/web/scripts/hub-split-cells.mjs` (a command-line tool) |
| `TSUNAGU_BASE_URL`, `TSUNAGU_TESTNET`, `TSUNAGU_LOAD`, `TSUNAGU_SCALE`, `TSUNAGU_T45`, `TSUNAGU_OPERATOR_ID`, `RUN_LONG`, `AGENT_RPC_URL`, `T45_RESULTS` | Switches for the end-to-end specs in `apps/web/e2e` |
| `TSUNAGU_LIVE_DEV`, `TSUNAGU_WASM_DIR` | Switch on the pocket's live dev-chain tests |
| `TSUNAGU_LIVE_TESTNET`, `OUTSIDE_NODE_RPC`, `QA_WALLET_INDEX` | The pocket's live public-network test (`test/live/public-network.live.test.ts`) |
| `LND_MACAROON_DIR`, `FEATURES_WORKER` | The Lightning specs' regtest LND macaroons; run the activity checks where the worker of the same build runs |

The development template is `apps/web/.env.example`. Build the oracle with `cargo build --release --locked -p tsunagu-holds --bin tsunagu-oracle` in `packages/pocket/rust`.

## Mainnet

This setup is for the public testnet. Mainnet needs the mainnet Fiber config (scripts and bootnodes from the `fnn` release's `config/mainnet/config.yml`, with `store_sync_writes: true` kept), `CKB_NETWORK=mainnet` (compose fixes it to `testnet`, so the file must be edited), and a review of the hub's liquidity and backup plan. RUSD is switched off on mainnet because its script is not configured there. Mainnet is not covered here and has not been tested.
