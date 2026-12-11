# Go-live checklist (public testnet)

From the operations audit of 11 Dec 2026 (25 steps), with each step's state at commit `2f8705e`. **Done** means it is in the repository and the evidence named was checked; **Not done** means it is not; **Needs a person** means it needs a decision, an account, money or a host only the operator has. Nothing here was run against a production host: there is none yet.

| # | Step | State | Evidence or what is missing |
|---|---|---|---|
| 1 | Pick the host and domain (HUMAN H-4) | Needs a person | |
| 2 | Provision 4 vCPU / 8 GB / 80 GB SSD; Docker and the Compose plugin; firewall open to 22, 80, 443, 8228 only | Needs a person | Sizing and cost: README, "Sizing and cost" |
| 3 | `./setup.sh https://<domain>`: fresh secrets, hub key pair, least-privilege token, `.env` mode 600 | Done, rerun due | Verified 6 Dec in WSL Docker. The compose file has changed since (healthchecks, `hub-prune`, `backup`, `run` volume); `docker compose config` passes, but `setup.sh` and `up` have not been rerun with it |
| 4 | `store_sync_writes: true` in `hub/config.testnet.yml` | Done | `hub/config.testnet.yml`. fnn v0.11.0-rc2 started from a config with this key logged `Store sync writes: true` (11 Dec, restore drill node). Payment latency with it on is NOT VERIFIED |
| 5 | Hub checkpoint pruning and log rotation in compose | Done | `hub-prune` service (`hub/prune-backups.sh`, exercised on a scratch folder: keeps the newest N by number, leaves other names, floor of 2, disk alert); `x-logging` 5 × 50 MB on every service |
| 6 | Healthchecks for web, worker and hub; `/api/health` and `/api/ready`; web and worker wait for a healthy hub | Done in code | Unit-tested (`apps/web/test/ops-health.test.ts`, `apps/worker/test/ops.test.ts`). The containers' healthchecks have not run in Docker yet |
| 7 | DB indexes migration and pool timeouts | Done | Indexes in migrations 0041, 0042 and 0072 (built concurrently, ADR-206); pool limits `DB_POOL_MAX`, `DB_STATEMENT_TIMEOUT_MS`, `DB_IDLE_IN_TRANSACTION_MS`, `DB_CONNECT_TIMEOUT_MS` (ADR-200, `packages/db/test/pool-settings.test.ts`) |
| 8 | Lazy `pocket-client` on pay forms; trim fonts | Partly done | The landing no longer loads the Klee font (ADR-180). Pay forms still load the pocket client eagerly |
| 9 | Order page views no longer drive the hub | Done | `lib/order-refresh.ts`: one refresh per order at a time, at most one per 5 s, a view waits at most 3 s. A page rate limit in `proxy.ts` was not added (see audit FIX-ops) |
| 10 | Immutable caching for WASM and art; `robots.ts`, `sitemap.ts`, og tags | Partly done | `robots`, `sitemap`, link-preview pictures and JSON-LD are built (ADR-197). No immutable cache header is set for the WASM or the art |
| 11 | Build images in CI and push to a registry; the server only pulls | Not done | README "Updating" gives build-then-swap on the server and the registry variant; no CI workflow builds the images yet |
| 12 | Fund the hub for the audience + 50% and split into 1,010 CKB coins; decide the per-pocket contribution | Needs a person | Knobs: README, "Hub liquidity" |
| 13 | `docker compose up -d`; migrations applied, hub `node_info`, worker `worker.started` | Done as a procedure | README "Steps"; `docker compose ps` now shows health |
| 14 | HTTPS proxy with HSTS; exactly one proxy | Done in docs | Caddy example with HSTS and `lb_try_duration` (directives checked against Caddy's docs; not run) |
| 15 | Security headers on the live URL; no `trust_proxy_headers_unset` warning | Not done | Needs the host. Verified on the local production build (:3400) in the audit; README step 4 gives the check |
| 16 | Backups: hourly `pg_dump`, media and oracle, newest hub checkpoint; keys and `.env` off-box | Done in code; off-box copy needs a person | `backup` service (`backup/backup.sh`, exercised with a stubbed `pg_dump`: complete sets, checksums, retention, a failed step leaves no set). Off-box: a host cron (RUNBOOK §2) and a password-manager entry |
| 17 | `RUNBOOK.md`: hub DR, DB restore, fnn upgrade, token rotation, refill, disk full | Done | `deploy/RUNBOOK.md` |
| 18 | Restore drill | Partly done | Hub: the dev testnet hub's newest checkpoint, round-tripped through the backup format, restored with `fnn --restore`, validated, and started with no network: same node id, 136 channels (115 marked Stale, 21 closed), 146 tenants (ADR-143). Database and media on a scratch VM: not run |
| 19 | Monitoring: alerts on error events, uptime check on `/api/ready`, disk alert at 70% | Done in code; accounts need a person | `ALERT_WEBHOOK_URL` from web, worker, `hub-prune` (disk at `HUB_DISK_ALERT_PCT`) and `backup`. Webhook delivery to a real Slack or Discord channel is NOT VERIFIED. The uptime monitor needs an account |
| 20 | Error tracking for web and worker | Done in code, off | `SENTRY_DSN` (envelope format unit-tested; never sent to a real Sentry project: NOT VERIFIED) |
| 21 | Own CKB node, or a second endpoint | Not done | `CKB_RPC_URL` now reaches the hub too, so one setting switches all three (README, "CKB node"). No node is run |
| 22 | qa/negative F1–F4 copy and outage states; 15-minute outages | Partly done | The four findings were fixed on 9 Dec and the hub-stopped case rerun and passed; the mining-stopped take-out (a five-minute stall) and 15-minute outages were not rerun |
| 23 | Smoke test on the live URL as a stranger | Not done | Needs the host |
| 24 | `QA_TEST_WALLETS_PUBLIC` unset; `OPERATOR_USER_IDS` set | Done | README defaults are safe |
| 25 | After launch: watch `hub.funds` and disk alerts daily; recycle closed pockets' liquidity | Not done | Ongoing; alerts now reach a webhook once it is set |
