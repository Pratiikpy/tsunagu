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

1. Fund the hub's address with testnet CKB from the [faucet](https://faucet.nervos.org). The hub reserves one coin per pocket it opens, so split the balance into many coins with `apps/web/scripts/hub-split-cells.mjs` (see `docs/TECHNICAL.md`).
2. `docker compose up -d`
3. Point the proxy at `127.0.0.1:3000`. Caddy example:

   ```
   tsunagu.example.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```

   Use one proxy in front of the app, and have it pass the visitor's address in `X-Forwarded-For` (Caddy and nginx both do). The app rate-limits per visitor using the last address in that header, which is the one your proxy adds; with a second proxy or a CDN in front, rate limits would see that proxy instead.

## Keep `deploy/.env` and the media volume safe

It holds the hub's funding key. Back it up somewhere private: losing it loses the hub's funds, and anyone holding it can spend them. It is git-ignored; never commit it.

The `media` volume holds the encrypted unlock files and the page pictures (shop photos, unlock covers). Back it up with the database: a restored database without it shows missing pictures and unlocks that can't be opened.

## Updating

```sh
git pull && docker compose up -d --build
```

The `migrate` container runs again first and applies any new schema migrations; the web app and worker start only after it succeeds.

## Settings you can change in `.env`

| Setting | Default | Meaning |
|---|---|---|
| `APP_PORT` | 3000 | Local port the proxy forwards to |
| `HUB_P2P_PORT` | 8228 | Public peer-to-peer port of the hub |
| `CKB_RPC_URL` | `https://testnet.ckbapp.dev/` | CKB node the app reads the chain from |
| `PLATFORM_FEE_BP` | 100 | Platform fee in basis points (1%) |
| `QA_WALLET_KEYS` | empty | Funded testnet keys handed to QA testers as a test wallet; leave empty for real users |
| `QA_TEST_WALLETS_PUBLIC` | empty | Set to `1` only for a hosted QA round: without it the test wallet stays off on an https site, because anyone signing in would get a funded key |
| `HUB_AUTO_ACCEPT_SHANNONS` | 100000000000 | What the hub adds to each new pocket (1,000 CKB): the most a new pocket can receive in one payment |
| `HUB_POCKET_TOKEN_CONTRIBUTION` | 10000000000 | RUSD base units (8 decimals) the hub adds to each pocket's RUSD channel (100 RUSD): what it can receive in RUSD. The hub's wallet must hold RUSD for this; if it runs out, new RUSD pockets open send-only and the app logs `token_opening_contribution_failed`. Fiber auto-accepts token channels with nothing on the hub's side, so `hub/config.testnet.yml` turns RUSD auto-accept off and the app accepts each opening itself |

## Mainnet

This setup is for the public testnet. Mainnet needs the mainnet Fiber config (scripts and bootnodes from the `fnn` release's `config/mainnet/config.yml`), `CKB_NETWORK=mainnet`, and a review of the hub's liquidity and backup plan. Mainnet is not covered here and has not been tested.
