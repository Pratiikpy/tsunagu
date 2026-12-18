<p align="center"><img src="docs/assets/hero.jpg" alt="Tsunagu: one link, every way to get paid" width="820"></p>

<h1 align="center">Tsunagu 繋ぐ</h1>

<p align="center"><b>One link. Every way to get paid.</b><br>Tips, a shop, memberships, invoices, paid questions and group orders where nobody is charged until the order fills.<br>Settled in seconds on <a href="https://www.fiber.world/">Fiber Network</a>, for a 1% fee.</p>

<p align="center">
  <a href="https://mytsunagu.online"><b>Try it live</b></a> ·
  <a href="https://mytsunagu.online/hana"><b>See a live page</b></a> ·
  <a href="https://youtu.be/JaTzPh3D4kc"><b>Watch the 3-minute film</b></a> ·
  <a href="docs/TECHNICAL.md"><b>How it works</b></a> ·
  <a href="docs/DEMO.md"><b>Walkthrough</b></a> ·
  <a href="https://x.com/usetsunagu"><b>@usetsunagu on X</b></a>
</p>

<p align="center">
  <a href="https://github.com/Pratiikpy/tsunagu/actions/workflows/ci.yml"><img src="https://github.com/Pratiikpy/tsunagu/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://mytsunagu.online"><img src="https://img.shields.io/badge/live-CKB%20testnet-2E2430?labelColor=F4B6C2" alt="Live on the public CKB testnet"></a>
  <a href="https://github.com/nervosnetwork/fiber/releases"><img src="https://img.shields.io/badge/Fiber-v0.11.0--rc2-2E2430?labelColor=BCDDB7" alt="Fiber v0.11.0-rc2"></a>
  <a href="#test-evidence"><img src="https://img.shields.io/badge/tests-776%20unit%20%C2%B7%2081%20end--to--end%20files-2E2430?labelColor=F6D98A" alt="776 unit tests and 81 end-to-end spec files"></a>
  <a href="https://youtu.be/JaTzPh3D4kc"><img src="https://img.shields.io/badge/film-3%20minutes-2E2430?labelColor=CBC3EC" alt="3-minute film"></a>
</p>

---

When a group buys something together, one person usually collects everyone's money into a personal
account, tracks it in a spreadsheet and sends refunds by hand if the order falls through. Joiners
have nothing but trust.

**Tsunagu fixes that with one link.** People join with their money held in their own pocket. It is
charged only when the order fills, and it goes back by itself if it doesn't. No escrow account, no
refunds to chase, and about 1% in fees instead of 10%.

The same page takes every other way to get paid: tips with a note, a shop with sizes and discount
codes, files that unlock when paid, memberships, invoices, paid questions, commissions and
bookings, revenue splits, settle-up between friends, pay per chapter, and pay per request for apps
and AI agents. A creator prices in any of 12 currencies and each visitor sees it in their own.

<p align="center"><img src="docs/assets/blocks.jpg" alt="Memberships, invoices, settle-up, a shop, unlocks, paid questions, splits and pay-per-request, all on one page with one balance" width="820"></p>

### How the money moves

<p align="center"><img src="docs/assets/flows.jpg" alt="A tip, a held join, a filled order charged together, and an automatic refund, recorded on the public CKB testnet" width="820"></p>

### What it looks like

<p align="center"><img src="docs/assets/screens.jpg" alt="Six real screens: a held join, an order charged together, an automatic refund, a paid question answered, a membership, and a pocket" width="900"></p>

### Why it needs Fiber

Every payment goes over [Fiber](https://www.fiber.world/), the payment-channel network on CKB, from
the payer's pocket straight to the payee's pocket.

- **Hold invoices** keep a joiner's money locked inside their own channel until the order fills or
  is cancelled. That is what makes "nobody is charged until it fills" possible without anyone
  holding the money, Tsunagu included.
- **Payments that cost a fraction of a cent** make a $2 chapter or a $6 share worth sending.
- **The hosted LSP** lets anyone own a channel and sign for it in the browser. The pocket's keys
  never leave the device, and it opens with a passkey: no seed phrase, nothing to install.

### Try it in two minutes

1. Open **[mytsunagu.online](https://mytsunagu.online)** and tap **Claim your link**.
2. Make a passkey and pick a look. On a phone that is your face, fingerprint or screen lock; on a
   computer, Windows Hello, Touch ID or your password manager. A passkey that can't protect a
   backup is offered **Keep the backup in this browser** instead.
3. Open your pocket: tap **Use a QA test wallet (testnet)** to fill it in one step, or connect JoyID
   and use the [Nervos faucet](https://faucet.nervos.org).
4. Add a tip jar or a group order, open your page in a second browser, and pay it as a fan.

Or just look first: **[mytsunagu.online/hana](https://mytsunagu.online/hana)** is a live page with a
tip jar, a paid question and a public group-order record.

Everything runs on the public CKB testnet with test money, through Tsunagu's own Fiber hub.

## Contents

| Document | What is in it |
|---|---|
| [docs/TECHNICAL.md](docs/TECHNICAL.md) | Architecture with a diagram, exactly how Fiber is used and why it is needed, the trust model, the security model, the evidence |
| [docs/DEMO.md](docs/DEMO.md) | A five-minute walkthrough |
| [docs/NOT-VERIFIED.md](docs/NOT-VERIFIED.md) | Every claim that has not been proven, in one list |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What comes next: product, business and engineering milestones |
| [docs/DECISIONS.md](docs/DECISIONS.md), [docs/SECURITY.md](docs/SECURITY.md) | Every design decision (ADR-1 to ADR-230), cited across the code; the full threat model |
| [docs/evidence/](docs/evidence/) | Proof a reader can check: public-network payments, a force-close recovered on chain, testnet transactions, the QA and audit rounds |
| [deploy/README.md](deploy/README.md), [RUNBOOK.md](deploy/RUNBOOK.md), [GO-LIVE.md](deploy/GO-LIVE.md) | Deploying, operating, and what is left before inviting the public |
| [NOTICE.md](NOTICE.md) | Third-party code and fonts |

## What is real, what is test-network only, and what is simulated

| Part | State | Proof |
|---|---|---|
| Pockets, channels, payments, held payments, settlement | **Real** Fiber v0.11.0-rc2 (release build), on the public CKB testnet and the dev chain. Every amount a test asserts is read back from the hub or the chain | `e2e/testnet.spec.ts` (3 journeys on the live testnet hub, 10 Dec), `e2e/tip.spec.ts`, `e2e/group-order.spec.ts`, [docs/evidence/testnet.md](docs/evidence/testnet.md) |
| Payments across a Fiber node Tsunagu does not run | **Real**, testnet: three payments crossed Fiber's public node `bottle`, two into pockets | [docs/evidence/public-network.md](docs/evidence/public-network.md) |
| A pocket recovering its money after the hub force-closes it | **Real**, dev chain: the pocket signed its own settlement to its exit address | [docs/evidence/force-close.md](docs/evidence/force-close.md), `e2e/force-close.spec.ts` |
| Lost-phone recovery | **Real**, testnet and dev chain: the money came back on chain to the owner's wallet | `e2e/recovery.spec.ts`, `e2e/recovery-rusd.spec.ts` |
| Passkeys | **Real** WebAuthn with the PRF extension; a passkey without it can keep its backup key in the browser (ADR-230). In tests the passkey is Chrome's **virtual authenticator**; synced passkeys on two real devices were not run | `e2e/auth.spec.ts` |
| Wallet funding | **Real** Fiber external funding signed by the person's CKB wallet through CCC. In tests a **CCC key signer stands in for JoyID**, whose window refuses automated passkeys | `e2e/wallet-funding.spec.ts` |
| RUSD (dollar stablecoin) | **Dev chain only**, with the dev chain's own token standing in for RUSD. Not run on testnet: the Stable++ faucet that issues testnet RUSD has been broken for everyone | `e2e/rusd*.spec.ts` |
| Pay with Bitcoin Lightning | **Dev chain only**: Fiber's Cross-Chain Hub and LND on **regtest Bitcoin** (the "test bridge"). Off on testnet until a testnet wrapped BTC and Lightning wallet exist (ADR-104) | `e2e/lightning.spec.ts`, `e2e/lightning-surfaces.spec.ts` |
| Keepsakes (a receipt kept on chain as a Spore) | **Dev chain only**. Off on testnet until its issuer is funded there (ADR-106) | `e2e/keepsake.spec.ts` |
| Filling a test pocket | **Simulated on the dev chain**: a dev funder fills pockets and test wallets. On testnet the guided start asks the public faucet, and QA testers can be given a funded test wallet (`QA_WALLET_KEYS`, off on any https site unless switched on) | `e2e/get-started.spec.ts` |
| The outside app paying over HTTP 402 | A Fiber node Tsunagu runs, **standing in for a third-party app** | `e2e/helper-api.spec.ts`, `e2e/rusd-api.spec.ts` |
| Web Push | Real VAPID and encryption, delivered to a **stand-in push service** in tests; never shown on a real phone | `e2e/notify.spec.ts`, `packages/notify` tests |
| Email codes | Real SMTP client, off unless configured. In tests the **dev email outbox** (a database table) stands in for a mail server | `e2e/features.spec.ts` |
| Exchange rates | Real CoinGecko rates, cached on the server | `e2e/local-price.spec.ts` |
| Hosted web address | **Live** at [mytsunagu.online](https://mytsunagu.online) on the public CKB testnet, with judges able to fill a pocket from a funded test wallet in one step | |
| Mainnet | **Not run.** A pinned network profile exists; it needs Fiber's final release and a review (ADR-155) | |

## Repository

| Path | What it is |
|---|---|
| `apps/web` | Next.js 16 app: public pages, the creator and fan screens, the pocket UI, the API routes |
| `apps/worker` | Reconciles payments with the hub, puts idle pockets to sleep, moves orders past their deadline, sends notifications, runs the sweeps |
| `packages/core` | Pure rules: amounts, fees, block configs, order states, unlock encryption, settle-up, keepsakes, Lightning terms |
| `packages/pocket` | The in-browser pocket: a Rust signer (a modified `fiber-lsp-sdk`, see NOTICE.md) built to WebAssembly, and its TypeScript runtime |
| `packages/gateway` | Typed client for the hub's RPC |
| `packages/payments` | Payment requests, the hash pool, reconciliation, refunds, split payouts |
| `packages/oracle` | Signs the release of a held payment once its condition is met |
| `packages/notify` | Web Push and email delivery |
| `packages/auth`, `packages/db` | Passkey sign-in; the PostgreSQL schema and its 55 migrations (drizzle) |
| `deploy/` | Docker Compose deployment, hub config, backups, runbook |
| `scripts/` | Font subsetting, the secret scan, the design-board converter |

## Running it

### On the public testnet, with Docker (the complete path)

Needs Docker Engine with the Compose plugin. `setup.sh` makes every secret fresh and starts a hub of
its own (the official `fnn` v0.11.0-rc2 release).

```sh
cd deploy
./setup.sh http://localhost:3000        # or https://your-domain behind an HTTPS proxy
# Fund the hub address it prints from https://faucet.nervos.org, then split it into coins:
#   (cd ../apps/web && HUB_FUNDING_KEY=<HUB_CKB_PRIVATE_KEY from deploy/.env> \
#      node scripts/hub-split-cells.mjs 30 1010)     # after pnpm install; 30 coins of 1,010 CKB
docker compose up -d
docker compose ps                        # every long-running service reads "healthy"
```

Open http://localhost:3000. Passkeys work on `http://localhost` and on https only. Every setting,
the liquidity the hub needs and day-two operations are in [deploy/README.md](deploy/README.md).
The Docker path was last run end to end on 6 Dec; since then the compose file gained healthchecks
and backup services and passes `docker compose config`.

### For development

Requirements: Node 22.12 or later, pnpm 10, Docker (PostgreSQL), a Rust toolchain (for the oracle),
and a Fiber v0.11.0-rc2 node with the hosted LSP enabled, on a CKB dev chain set up the way Fiber's
own end-to-end tests do ([nervosnetwork/fiber](https://github.com/nervosnetwork/fiber), `tests/`) or
on testnet.

```sh
pnpm install
pnpm -r --filter "./packages/**" run build           # the web app and worker import the built packages
docker run -d --name tsunagu-pg -p 55432:5432 \
  -e POSTGRES_USER=tsunagu -e POSTGRES_PASSWORD=tsunagu-dev-only -e POSTGRES_DB=tsunagu postgres:17
(cd packages/pocket/rust && cargo build --release --locked -p tsunagu-holds --bin tsunagu-oracle)
cp apps/web/.env.example apps/web/.env.local         # fill in the hub URL, operator token, node id,
                                                     # TOKEN_KEY, ORACLE_BIN and TSUNAGU_ORACLE_SECRET
(cd packages/db && node --env-file=../../apps/web/.env.local --experimental-strip-types src/migrate.ts)
(cd apps/web && npx next build && npx next start -p 3000)
(cd apps/worker && pnpm run build && node --env-file=../web/.env.local dist/main.js)
```

The web app refuses to start, naming each missing setting, without `DATABASE_URL`, `RP_ID`,
`RP_ORIGIN`, `HUB_RPC_URL`, `LSP_OPERATOR_TOKEN`, `CKB_RPC_URL`, `LSP_NODE_ID`, `TOKEN_KEY`,
`ORACLE_BIN`, `ORACLE_STATE` and `TSUNAGU_ORACLE_SECRET`. RUSD, Lightning, keepsakes and email are
off until their settings are given; `apps/web/.env.example` lists them.

### Checks

```sh
pnpm check                      # lint, type checks and every unit test (the database tests need DATABASE_URL)
cd apps/web && npx playwright test   # end to end: real pockets in Chromium against the hub
git config core.hooksPath .githooks  # once: the pre-commit secret scan
```

## Test evidence

Counted from the repository:

| What | Count | State |
|---|---|---|
| Unit and database tests | 776 (core 392, pocket 97, payments 58, notify 50, web 90, db 26, gateway 23, worker 21, auth 17, oracle 2) | All pass |
| End-to-end spec files | 81 files, about 158 tests: real pockets in Chromium, one browser per person, every amount read back from the hub or the chain | Full regression: 80 of 81 files pass on phone and 81 of 81 on desktop. The remaining one, a lost-phone recovery with RUSD, passed on 11 Dec and is held up on the shared dev hub by Fiber's watchtower signing limit ([NOT-VERIFIED](docs/NOT-VERIFIED.md)) |
| Testnet journeys | `e2e/testnet.spec.ts`, 3 journeys | Passed against the live testnet hub on 10 Dec |
| Database migrations | 55 files (`0000` to `0093`; numbers are grouped by the change that added them) | All applied on the dev database |
| Rust (signer, holds, oracle) | Run by CI on every push | [GitHub Actions](https://github.com/Pratiikpy/tsunagu/actions/workflows/ci.yml) |

The QA and audit rounds behind these numbers are summarised in
[docs/evidence/qa-and-audits.md](docs/evidence/qa-and-audits.md).

## Licence and credits

Third-party code and fonts are listed in [NOTICE.md](NOTICE.md): a modified copy of Fiber's
`fiber-lsp-sdk` (MIT) and three fonts under the SIL Open Font License. The project's own licence is
to be decided by its owner; until then no licence is granted.
