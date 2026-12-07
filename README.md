# Tsunagu

One link where a creator or a small community gets paid every way they need: tips with a note,
group orders that only charge if they fill, goals, paid replies, unlocks, a shop, invoices,
memberships, splits with collaborators, settle-up with friends, pay per chapter, and pay-per-request
access for apps and AI agents. Every payment moves over [Fiber](https://www.fiber.world/), the
payment-channel network on CKB, straight from the payer's pocket to the creator's pocket. A creator
chooses CKB or RUSD (a dollar stablecoin) for each block that takes payment; RUSD has been proven on
a local dev chain only, not yet on the public testnet (see below).

The pocket runs in the browser. Keys never leave the device: the Fiber channel signer is compiled to
WebAssembly and opened with a passkey. Tsunagu's server hosts the page, quotes prices and keeps
records; it cannot move anyone's money.

## What makes it different

- **Money that waits.** Group orders, goals and paid replies use *provable holds*: the payer's money
  is locked in their own channel with a hash lock and released only when the condition is met (the
  order fills, the goal is reached, the answer is stored). If it isn't, the creator's pocket cancels
  every hold the next time it opens (an order closed early or past its deadline, a request declined
  or unanswered), and each payer's money is back in their own pocket, which signs the last step when
  it next opens. No escrow account, no refunds to chase. What happens if the creator never opens
  Tsunagu again, or a payer is away at settlement, is being tested on the public testnet (T-4, T-5;
  a hold is not released by its expiry alone, ADR-4).
- **Pockets, not accounts.** Each person has a Fiber channel to a hosted LSP hub. Opening one takes a
  passkey; there is no seed phrase to write down. A recovery kit, encrypted under the passkey and
  saved before every signature, brings the money back to the person's own wallet from a new phone if
  the old one is lost. It can only settle, never sign a payment.
- **Built for people who don't hold crypto.** Creators can price in their own currency and each
  payment converts at that moment's rate; prices show in the viewer's money, receipts say what a
  payment was worth when it was made, and every money state shown comes from the hub.
- **A stablecoin beside CKB.** A pocket can hold RUSD next to its CKB. The hub puts its own RUSD on
  its side of each pocket's RUSD channel so the pocket can receive, and each paid block names its
  asset on every price, receipt, total and export.

## Repository

| Path | What it is |
|---|---|
| `apps/web` | Next.js 16 app: public pages, creator screens, the pocket UI, API routes |
| `apps/worker` | Reconciles payments with the hub, sleeps idle pockets, moves orders past their deadline |
| `packages/core` | Pure rules: amounts, fees, block configs, campaign states, unlock encryption, settle-up |
| `packages/pocket` | The in-browser pocket: Rust signer (modified `fiber-lsp-sdk`, see NOTICE.md) built to WASM, plus its TypeScript runtime |
| `packages/gateway` | Typed client for the hub's RPC |
| `packages/payments` | Payment requests, hash pool, reconciliation, split payouts |
| `packages/oracle` | Signs the release of a hold once its condition is met |
| `packages/notify` | Web Push delivery (VAPID, encrypted payloads) |
| `packages/auth`, `packages/db` | Passkey sign-in; PostgreSQL schema and migrations (drizzle) |
| `scripts/` | Font subsetting, secret scan |

## Running it

To deploy on a server (testnet): `cd deploy && ./setup.sh https://your-domain`, then
`docker compose up -d`; see [deploy/README.md](deploy/README.md). For development:

Requirements: Node 22.12+, pnpm 10, Docker (PostgreSQL), and a Fiber v0.11.0-rc2 hub with the LSP
enabled on a CKB dev chain or testnet.

```sh
pnpm install
cp apps/web/.env.example apps/web/.env.local   # fill in the hub URL, operator token, TOKEN_KEY, node id
(cd packages/db && pnpm run migrate)
(cd apps/web && npx next build && npx next start -p 3000)
(cd apps/worker && node dist/main.js)
```

The web app also needs `ORACLE_BIN`, `ORACLE_STATE` and `TSUNAGU_ORACLE_SECRET` (the oracle is built
with `cargo build --release --locked -p tsunagu-holds --bin tsunagu-oracle` in `packages/pocket/rust`),
and refuses to start without them. Every setting is listed in [deploy/README.md](deploy/README.md).
To pay in RUSD on a dev chain, also set `RUSD_TYPE_SCRIPT` (the chain's test token) and
`HUB_POCKET_TOKEN_CONTRIBUTION`, and whitelist the token on the hub without an auto-accept amount.

`pnpm check` runs lint, type checks and unit tests; the database tests need PostgreSQL and
`DATABASE_URL`. The end-to-end suite (`apps/web/e2e`, Playwright with a virtual passkey
authenticator) drives real pockets against the hub: `npx playwright test` from `apps/web`. Enable the
pre-commit secret scan once with `git config core.hooksPath .githooks`.

## What is real and what is not

Each row names the test that proves it. "Dev chain" is Fiber's local end-to-end environment (a CKB
dev chain and a release-build hub); "testnet" is the public CKB testnet with Tsunagu's own hub.

| Part | Status | Proof |
|---|---|---|
| Pockets, channels, payments, holds, settlement | Real Fiber v0.11.0-rc2, on the dev chain and on testnet; every amount is read back from the hub or the chain | `e2e/tip.spec.ts`, `e2e/group-order.spec.ts`, `e2e/testnet.spec.ts` and the specs listed in [docs/TECHNICAL.md](docs/TECHNICAL.md) section 5 |
| RUSD payments | **Built for every block that takes payment except settle-up, which stays in CKB. Proven on the dev chain only, with the dev chain's own test token. Not run on testnet:** the Stable++ faucet that issues testnet RUSD fails for everyone, so no testnet RUSD could be obtained. Mainnet RUSD is not configured | `e2e/rusd.spec.ts` (tip jar, add and take out), `e2e/rusd-blocks.spec.ts` (group order, early close, shop, split, one channel per pocket), `e2e/rusd-flows.spec.ts` (goal, question, unlock, club, invoice, chapters), `e2e/rusd-api.spec.ts` (apps API); each checks the hub's balances |
| Passkeys and lost-phone recovery | Real WebAuthn (PRF) and a real recovery flow: the kit is restored recovery-only, the hub force-closes, and the new device signs each settlement step until Fiber's settlement of the channel is over on chain (no cell of it left under the commitment lock); what arrived is read from the settlement's own transactions, so an unrelated deposit never counts (ADR-35). A step that can't pay its own network fee asks the person to put CKB in the old pocket's fee reserve from their wallet; what isn't used comes back. Tested with Chrome's virtual authenticator in one browser; synced passkeys across two real devices not run. The fee-reserve top-up has not run end to end | `e2e/recovery.spec.ts` on the dev chain and on testnet (chain read), `e2e/recovery-rusd.spec.ts` (a pocket with CKB and RUSD, both back on chain with its fee reserve; dev chain), the settlement walk tested against the real testnet recovery in `packages/core`; money held in an order at the moment of loss: `e2e/recovery-holds.spec.ts`, a long run that has not finished |
| Wallet funding | Fiber external funding signed by the person's CKB wallet through CCC; JoyID's own window not run | `e2e/wallet-funding.spec.ts` (CCC key signer), `e2e/testnet.spec.ts` |
| Notifications | Real Web Push (VAPID, encrypted); verified against a stand-in push service, not a real phone. Kinds: money waiting and money about to go back, sales and treats, new and delivered requests, requests and orders due within a day, an order filled, a renewal open, a daily supporters summary; each follows the person's switches and quiet hours in their own time zone (saved at sign-up) | `e2e/notify.spec.ts` (the waiting push, end to end through the worker), `packages/notify` tests on PostgreSQL (what each kind sends, the warning windows, switches and quiet hours), `e2e/settings.spec.ts` (the time zone) |
| Unlock and chapter encryption | Real AES-256-GCM on the device; files stored encrypted | `e2e/unlock.spec.ts`, `e2e/metered.spec.ts`, unit tests in `packages/core` |
| Pictures | Shop photos and unlock covers are shrunk (covers blurred) in the browser before upload, checked from their bytes on the server, and kept on the `media` volume | `e2e/pictures.spec.ts` |
| Settings and profile | Name, line, picture, notification choices, the lost-phone page and fees | `e2e/settings.spec.ts` |
| Public page on desktop | Three columns at 1,100 px and wider | `e2e/desktop.spec.ts` |
| Local-currency prices | Real CoinGecko rates, cached on the server; creators may price in 12 currencies (group orders and goals are set in CKB or RUSD); no rate means no charge | `e2e/local-price.spec.ts` (dev chain and testnet) |
| Receive limit | A pocket can receive in one payment what the hub put on its side (1,000 CKB in the deploy; 200 on today's testnet hub until it switches). Larger payments are refused before anything is charged, and room already promised to other payments is counted, under a per-pocket lock | `e2e/not-enough.spec.ts` (dev chain and testnet) |
| Public CKB testnet | These features ran end to end on Tsunagu's own testnet hub: wallet funding, treats, take-out, add money, group orders, goals, questions, commissions, bookings, unlocks, the shop, invoices, memberships, splits, settle-up, chapters, stats, the stream overlay, a price in US dollars, the receive limit, lost-phone recovery and the apps API paid by an outside Fiber node. **Not run on testnet:** RUSD, push delivery, the 21-payment timing run, the pledge-refund edge case | `testnet/results/2026-12-06-*.log` and `recovery*-testnet.log` (workspace) and the specs above |
| Test wallets | The funded QA wallet is off on any https site unless `QA_TEST_WALLETS_PUBLIC=1`, and never on mainnet | `apps/web/app/api/dev/wallet-key/route.ts` (not covered by an automated test) |
| Provable holds | Need a ~20-line change to `fiber-lsp-sdk` (hash-only hold authorization), carried in this repo and not yet accepted upstream | `e2e/group-order.spec.ts`, `e2e/group-order-edges.spec.ts` |

How it is built, where Fiber does the work, the security model and the evidence (tests and testnet
transactions) are in [docs/TECHNICAL.md](docs/TECHNICAL.md); what comes next is in
[docs/ROADMAP.md](docs/ROADMAP.md).

## Licence and credits

Third-party code and fonts are listed in [NOTICE.md](NOTICE.md). Fonts (Mochiy Pop One, Zen Maru
Gothic, Klee One) are subset and self-hosted under the SIL Open Font License; licences are in
`apps/web/app/fonts`.
