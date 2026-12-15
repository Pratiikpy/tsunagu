# Tsunagu

**Nobody's charged until the order fills.** Tsunagu is a payment page for people who collect money
from a group: the friend running a group order for merch or a bulk buy, the community raising money
for a goal, the creator taking paid questions or commissions. People join with their money held in
their own pocket; it is charged only if the order fills or the work is delivered, and released back
to them if not. No escrow account and no refunds to chase.

The same link then takes every other kind of payment a creator or a small community needs: tips with
a note, a shop with choices and discount codes, paid unlocks, memberships with members-only posts,
invoices, pay per chapter, revenue splits with collaborators, settle-up between friends, and
pay-per-request access for apps and AI agents.

Every payment moves over [Fiber](https://www.fiber.world/), the payment-channel network on CKB,
from the payer's pocket to the payee's pocket. The pocket runs in the browser: its keys never leave
the device, and it opens with a passkey. Tsunagu's server hosts the pages, quotes prices and keeps
records; it cannot spend anyone's money.

**Who it is for.** Group-order organizers first, creators second. Fans and buyers get a fan account
with no public page.

**Where it runs.** Live at **[mytsunagu.online](https://mytsunagu.online)** on the public CKB testnet
with Tsunagu's own Fiber hub, and on a local CKB dev chain for the automated tests. Nothing here uses
real money.

**The film.** [Watch the 3-minute film](https://youtu.be/JaTzPh3D4kc): the problem, then sign-up,
a tip, a group order held and charged together, an automatic refund and a paid question, recorded
live on the public CKB testnet.

## Contents

| Document | What is in it |
|---|---|
| [docs/TECHNICAL.md](docs/TECHNICAL.md) | Architecture with a diagram, exactly how Fiber is used and why it is needed, the trust model, the security model, the evidence |
| [docs/DEMO.md](docs/DEMO.md) | A five-minute walkthrough |
| [docs/NOT-VERIFIED.md](docs/NOT-VERIFIED.md) | Every claim that has not been proven, in one list |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What comes next: product, business and engineering milestones |
| [docs/DECISIONS.md](docs/DECISIONS.md), [docs/SECURITY.md](docs/SECURITY.md) | Every design decision (ADR-1 to ADR-228), cited across the code; the full threat model |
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
| Passkeys | **Real** WebAuthn with the PRF extension. In tests the passkey is Chrome's **virtual authenticator**; synced passkeys on two real devices were not run | `e2e/auth.spec.ts` |
| Wallet funding | **Real** Fiber external funding signed by the person's CKB wallet through CCC. In tests a **CCC key signer stands in for JoyID**, whose window refuses automated passkeys | `e2e/wallet-funding.spec.ts` |
| RUSD (dollar stablecoin) | **Dev chain only**, with the dev chain's own token standing in for RUSD. Not run on testnet: the Stable++ faucet that issues testnet RUSD has been broken for everyone | `e2e/rusd*.spec.ts` |
| Pay with Bitcoin Lightning | **Dev chain only**: Fiber's Cross-Chain Hub and LND on **regtest Bitcoin** (the "test bridge"). Off on testnet until a testnet wrapped BTC and Lightning wallet exist (ADR-104) | `e2e/lightning.spec.ts`, `e2e/lightning-surfaces.spec.ts` |
| Keepsakes (a receipt kept on chain as a Spore) | **Dev chain only**. Off on testnet until its issuer is funded there (ADR-106) | `e2e/keepsake.spec.ts` |
| Filling a test pocket | **Simulated on the dev chain**: a dev funder fills pockets and test wallets. On testnet the guided start asks the public faucet, and QA testers can be given a funded test wallet (`QA_WALLET_KEYS`, off on any https site unless switched on) | `e2e/get-started.spec.ts` |
| The outside app paying over HTTP 402 | A Fiber node Tsunagu runs, **standing in for a third-party app** | `e2e/helper-api.spec.ts`, `e2e/rusd-api.spec.ts` |
| Web Push | Real VAPID and encryption, delivered to a **stand-in push service** in tests; never shown on a real phone | `e2e/notify.spec.ts`, `packages/notify` tests |
| Email codes | Real SMTP client, off unless configured. In tests the **dev email outbox** (a database table) stands in for a mail server | `e2e/features.spec.ts` |
| Exchange rates | Real CoinGecko rates, cached on the server | `e2e/local-price.spec.ts` |
| Hosted web address | **None yet**. The Docker deployment exists and is documented; it has not been brought up on a public host | [deploy/GO-LIVE.md](deploy/GO-LIVE.md) |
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
NOT VERIFIED: `setup.sh` and `docker compose up` have not been rerun since the compose file gained
its healthchecks and backup services (the file passes `docker compose config`).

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

Counted from the repository at commit `a6d301b`:

| What | Count | State |
|---|---|---|
| Unit and database tests | 763 (core 391, pocket 97, payments 58, notify 50, web 78, db 26, gateway 23, worker 21, auth 17, oracle 2) | All pass on `a6d301b` |
| End-to-end spec files | 81 files, about 158 tests | Full regression on `2f8705e`, phone then desktop, one spec file at a time: desktop 79 of 81 files green, phone 67 of 81. Every failure was classified and the 16 failing files rerun on `a6d301b` after fixes: 15 now pass. Product fixes: a tip sent without a name showed the sender's name on the thank-you wall; treat and share buttons failed axe; a pocket opening the hub dropped before signing now restarts; a badly shaped discount code is refused before any request. The rest were tests behind the current wording or depending on another test's block miner. `recovery-rusd`: BLOCKED on the dev hub (fnn's watchtower signing limit, filled by abandoned test recoveries; docs/NOT-VERIFIED.md); it passed on 11 Dec |
| Testnet journeys | `e2e/testnet.spec.ts`, 3 journeys | Passed against the live testnet hub on 10 Dec |
| Database migrations | 55 files (`0000` to `0093`; numbers are grouped by the change that added them) | All applied on the dev database |
| Rust (signer, holds, oracle) | Run by CI on every push | CI has not run on GitHub: nothing is pushed |

The QA and audit rounds behind these numbers are summarised in
[docs/evidence/qa-and-audits.md](docs/evidence/qa-and-audits.md).

## Licence and credits

Third-party code and fonts are listed in [NOTICE.md](NOTICE.md): a modified copy of Fiber's
`fiber-lsp-sdk` (MIT) and three fonts under the SIL Open Font License. The project's own licence is
to be decided by its owner; until then no licence is granted.
