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

## Keep `deploy/.env` safe

It holds the hub's funding key. Back it up somewhere private: losing it loses the hub's funds, and anyone holding it can spend them. It is git-ignored; never commit it.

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
| `HUB_AUTO_ACCEPT_SHANNONS` | 100000000000 | What the hub adds to each new pocket (1,000 CKB): the most a new pocket can receive in one payment |

## Mainnet

This setup is for the public testnet. Mainnet needs the mainnet Fiber config (scripts and bootnodes from the `fnn` release's `config/mainnet/config.yml`), `CKB_NETWORK=mainnet`, and a review of the hub's liquidity and backup plan. Mainnet is not covered here and has not been tested.
