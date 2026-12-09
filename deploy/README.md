# Deploying Tsunagu

Four containers on one Linux server: Postgres, the Fiber hub (the official `fnn` v0.11.0-rc2 release with the hosted LSP, SHA-256 checked), the web app and its job worker. A one-shot `migrate` container applies the database schema before the app starts.

## What you need

- A Linux server with Docker Engine and the Compose plugin, and a domain pointing at it.
- An HTTPS reverse proxy for that domain (Caddy, nginx). Passkeys and Web Push only work over https.
- Port 8228/tcp open to the internet: the hub's peer-to-peer port. Nothing else is published publicly; the app listens on `127.0.0.1:3000` for the proxy, and the hub's RPC stays inside the compose network.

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

1. Fund the hub's address with testnet CKB from the [faucet](https://faucet.nervos.org). The hub reserves one coin per pocket it opens, so split the balance into many coins with `apps/web/scripts/hub-split-cells.mjs` (usage is in the header of that script: `HUB_FUNDING_KEY=0x… node scripts/hub-split-cells.mjs 30 1010`, which makes 30 coins of 1,010 CKB). Each coin must cover the hub's contribution to a pocket (1,000 CKB by default) plus 10 CKB for fees.
2. `docker compose up -d`
3. Point the proxy at `127.0.0.1:3000`. Caddy example:

   ```
   tsunagu.example.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```

   Use one proxy in front of the app, and have it pass the visitor's address in `X-Forwarded-For` (Caddy and nginx both do). The app rate-limits per visitor using the last address in that header, which is the one your proxy adds; with a second proxy or a CDN in front, rate limits would see that proxy instead.

   `docker-compose.yml` sets `TRUST_PROXY_HEADERS: "true"` for this. Keep it: without it every visitor and every app is one client, so one busy app uses up the apps API's unpaid-quote limit (3 open quotes per client per creator) for all the others, every Lightning payer shares one limit of 3 open invoices, and everyone shares each rate limit. The web app logs `trust_proxy_headers_unset` at start when `RP_ORIGIN` is https and the setting is off.

## Keep `deploy/.env` and the media volume safe

It holds the hub's funding key. Back it up somewhere private: losing it loses the hub's funds, and anyone holding it can spend them. It is git-ignored; never commit it.

The `media` volume holds the encrypted unlock files and the page pictures (shop photos, unlock covers). Back it up with the database: a restored database without it shows missing pictures and unlocks that can't be opened.

## Updating

```sh
git pull && docker compose up -d --build
```

The `migrate` container runs again first and applies any new schema migrations; the web app and worker start only after it succeeds.

## Settings

Every variable the code reads is listed here, grouped by who sets it. `docker compose` builds the container environment from the `x-app-env` block of `docker-compose.yml`, so a variable that block does not pass on never reaches the app or the worker, whatever `.env` says.

### Written by `setup.sh` into `deploy/.env` (leave them alone)

| Variable | Used by | Meaning |
|---|---|---|
| `RP_ORIGIN` | web, worker | The public https address of the app. Passkeys are bound to it, and it decides whether session cookies are `Secure` |
| `RP_ID` | web | The origin's host name (the WebAuthn relying party id) |
| `POSTGRES_PASSWORD` | db, web, worker | Database password; also builds `DATABASE_URL` |
| `TOKEN_KEY` | web, worker | 32 random bytes, hex. Encrypts each pocket's hub token at rest. Losing it makes every stored token unreadable |
| `TSUNAGU_ORACLE_SECRET` | web | Seals the oracle's signing state in the `oracle` volume |
| `FIBER_SECRET_KEY_PASSWORD` | hub | Password for the hub's node key |
| `HUB_CKB_PRIVATE_KEY`, `HUB_CKB_ADDRESS` | hub | The hub's funding key and its testnet address |
| `HUB_BISCUIT_PUBLIC_KEY`, `HUB_BISCUIT_PRIVATE_KEY` | hub | The hub's RPC signing key pair |
| `LSP_OPERATOR_TOKEN` | web, worker | The least-privilege operator token the app calls the hub with |
| `LSP_NODE_ID` | web | The hub's node id, recorded after its first start |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | web, worker | Web Push keys; the subject defaults to `RP_ORIGIN`. Without both keys, notifications are off |

### Optional, in `deploy/.env`

| Setting | Default | Meaning |
|---|---|---|
| `APP_PORT` | 3000 | Local port the proxy forwards to |
| `HUB_P2P_PORT` | 8228 | Public peer-to-peer port of the hub |
| `CKB_RPC_URL` | `https://testnet.ckbapp.dev/` | CKB node the app and worker read the chain from |
| `PLATFORM_FEE_BP` | 100 | Platform fee in basis points (1%), shown to payers and quoted to apps. Tsunagu collects it as the hub's routing fee |
| `HUB_AUTO_ACCEPT_SHANNONS` | 100000000000 | What the hub adds to each new pocket (1,000 CKB): the most a new pocket can receive in one payment. Read by the hub only |
| `HUB_POCKET_TOKEN_CONTRIBUTION` | 10000000000 | RUSD base units (8 decimals) the hub adds to each pocket's RUSD channel (100 RUSD): what a pocket can receive in RUSD. The hub's wallet must hold RUSD for this; if it runs out, new RUSD pockets open send-only and the app logs `token_opening_contribution_failed`. Fiber auto-accepts token channels with nothing on the hub's side, so `hub/config.testnet.yml` turns RUSD auto-accept off and the app accepts each opening itself (ADR-24). Read by the web app (to accept) and the worker (to alert) |
| `QA_WALLET_KEYS` | empty | Funded testnet keys handed to QA testers as a test wallet; leave empty for real users |
| `OPERATOR_USER_IDS` | empty | Comma-separated user ids (from `users.id`) that may open `/home/operator`, the Tsunagu-wide traction page. Everyone else, signed in or not, gets the ordinary 404. Empty: nobody |
| `QA_TEST_WALLETS_PUBLIC` | empty | Set to `1` only for a hosted QA round: without it the test wallet stays off on an https site, because anyone signing in would get a funded key |

### Fixed by `docker-compose.yml` and the Dockerfile (edit the file to change them)

| Variable | Value | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgres://tsunagu:…@db:5432/tsunagu` | Built from `POSTGRES_PASSWORD` |
| `HUB_RPC_URL` | `http://hub:8227` | The hub's RPC, reachable only inside the compose network |
| `CKB_NETWORK` | `testnet` | Network the wallet, invoices and RUSD script are chosen for. Not read from `.env` |
| `DEV_CHAIN` | `false` | Must stay false: true switches on the dev-chain funder and test paths |
| `TRUST_PROXY_HEADERS` | `true` | Rate limits and the apps API's per-client quote limit read the visitor's address from `X-Forwarded-For`; set it only behind a proxy you control. Without it every app counts as one client (the app warns at start) |
| `TSUNAGU_BASE_URL` | `RP_ORIGIN` | Passed through, but only the Playwright config reads it; the app does not |
| `ORACLE_BIN`, `ORACLE_STATE` | `/usr/local/bin/tsunagu-oracle`, `/data/oracle/state` | The oracle binary and its state (Dockerfile; the web app refuses to start without them) |
| `MEDIA_DIR` | `/data/media` | Where encrypted unlock files and page pictures are stored (Dockerfile; the `media` volume) |

### Read by the code, not passed on by `docker-compose.yml`

The worker's operator alerts have defaults that suit the stock deploy. To change one, add `NAME: ${NAME:-}` to `x-app-env` in `docker-compose.yml` and set it in `.env`.

| Variable | Default | Meaning |
|---|---|---|
| `HUB_POCKET_CONTRIBUTION_CKB` | 1000 | What the worker assumes the hub adds to each pocket, in CKB, to size a usable coin (this plus 10 CKB). It does not follow `HUB_AUTO_ACCEPT_SHANNONS`: if you change that, change this to match |
| `HUB_MIN_FUNDS_CKB` | 10000 | The worker logs `hub.funds` when the hub's spendable CKB falls under this |
| `HUB_MIN_COINS` | 5 | ...or when fewer coins than this are big enough to fund a pocket |
| `HUB_MIN_TOKEN_POCKETS` | 10 | The worker logs `hub.token-funds` when the hub's RUSD would fund fewer pockets than this |
| `TENANT_IDLE_MS` | 600000 | How long a pocket must be idle before the worker puts its hub runtime to sleep |

### Development and test only (never set in a deployment)

| Variable | Meaning |
|---|---|
| `DEV_CHAIN`, `DEV_FIXTURE_RPC_URL`, `DEV_FIXTURE_FUNDING_KEY` | The dev chain's funder, used to fill pockets and test wallets without a faucet |
| `CONTRACTS_DIR` | Fiber's deployed contract binaries, served to the pocket on a dev chain |
| `RUSD_TYPE_SCRIPT` | The dev chain's own test token as JSON, used as RUSD. The web app reads it only when `DEV_CHAIN=true`; the worker reads it whatever `DEV_CHAIN` is |
| `NEXT_DIST_DIR` | A second Next.js build folder, so a QA copy runs while another is rebuilt |
| `HUB_FUNDING_KEY` | Read by `apps/web/scripts/hub-split-cells.mjs` (a command-line tool) |
| `TSUNAGU_BASE_URL`, `TSUNAGU_TESTNET`, `TSUNAGU_LOAD`, `TSUNAGU_SCALE`, `TSUNAGU_T45`, `RUN_LONG`, `AGENT_RPC_URL`, `T45_RESULTS` | Switches for the end-to-end specs in `apps/web/e2e` |
| `TSUNAGU_LIVE_DEV`, `TSUNAGU_WASM_DIR` | Switch on the pocket's live dev-chain tests |

The development template is `apps/web/.env.example`. It does not list `ORACLE_BIN`, `ORACLE_STATE` or `TSUNAGU_ORACLE_SECRET`, which the web app requires; build the oracle with `cargo build --release --locked -p tsunagu-holds --bin tsunagu-oracle` in `packages/pocket/rust`.

## Mainnet

This setup is for the public testnet. Mainnet needs the mainnet Fiber config (scripts and bootnodes from the `fnn` release's `config/mainnet/config.yml`), `CKB_NETWORK=mainnet` (compose fixes it to `testnet`, so the file must be edited), and a review of the hub's liquidity and backup plan. RUSD is switched off on mainnet because its script is not configured there. Mainnet is not covered here and has not been tested.
