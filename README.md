# Tsunagu

One link where a creator or a small community gets paid every way they need: tips with a note,
group orders that only charge if they fill, goals, paid replies, unlocks, a shop, invoices,
memberships, splits with collaborators, settle-up with friends, pay per chapter, and pay-per-request
access for apps and AI agents. Every payment moves over [Fiber](https://www.fiber.world/), the
payment-channel network on CKB, straight from the payer's pocket to the creator's pocket.

The pocket runs in the browser. Keys never leave the device: the Fiber channel signer is compiled to
WebAssembly and opened with a passkey. Tsunagu's server hosts the page, quotes prices and keeps
records; it cannot move anyone's money.

## What makes it different

- **Money that waits.** Group orders, goals and paid replies use *provable holds*: the payer's money
  is locked in their own channel with a hash lock and released only when the condition is met (the
  order fills, the goal is reached, the answer is stored). If it isn't, the lock times out and the
  money goes back by itself. No escrow account, no refunds to chase.
- **Pockets, not accounts.** Each person has a Fiber channel to a hosted LSP hub. Opening one takes a
  passkey; there is no seed phrase to write down. A recovery kit, encrypted under the passkey and
  saved before every signature, brings the money back to the person's own wallet from a new phone if
  the old one is lost. It can only settle, never sign a payment.
- **Built for people who don't hold crypto.** Creators can price in their own currency and each
  payment converts at that moment's rate; prices show in the viewer's money, receipts say what a
  payment was worth when it was made, and every money state shown comes from the hub.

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
| `packages/auth`, `packages/db` | Passkey sign-in; PostgreSQL schema and migrations (drizzle) |
| `scripts/` | Font subsetting, secret scan |

## Running it

To deploy on a server (testnet): `cd deploy && ./setup.sh https://your-domain`, then
`docker compose up -d`; see [deploy/README.md](deploy/README.md). For development:

Requirements: Node 22.12+, pnpm 10, Docker (PostgreSQL), and a Fiber v0.11.0-rc2 hub with the LSP
enabled on a CKB dev chain or testnet.

```sh
pnpm install
cp apps/web/.env.example apps/web/.env.local   # fill in the hub URL, operator token, TOKEN_KEY
(cd packages/db && pnpm run migrate)
(cd apps/web && npx next build && npx next start -p 3000)
(cd apps/worker && node dist/main.js)
```

`pnpm check` runs lint, type checks and unit tests. The end-to-end suite (`apps/web/e2e`, Playwright
with a virtual passkey authenticator) drives real pockets against the hub: `npx playwright test`
from `apps/web`. Enable the pre-commit secret scan once with `git config core.hooksPath .githooks`.

## What is real and what is not

| Part | Status |
|---|---|
| Pockets, channels, payments, holds, settlement | Real Fiber v0.11.0-rc2, on a local CKB dev chain and on the public testnet; every e2e test checks balances on the hub or the chain |
| Passkeys and lost-phone recovery | Real WebAuthn (PRF) and a real recovery flow (kit restored recovery-only, hub force-close, settlement to the owner's wallet, checked on chain); tested with Chrome's virtual authenticator in one browser, real synced passkeys across devices not yet |
| Wallet funding | Fiber external funding signed by the person's CKB wallet through CCC; JoyID's own window not yet run |
| Notifications | Real Web Push (VAPID, encrypted); verified against a stand-in push service, a real phone not yet |
| Unlock and chapter encryption | Real AES-256-GCM on the device; files stored encrypted |
| Local-currency prices | Real CoinGecko rates, cached on the server; creators may price in 12 currencies (group orders and goals stay in CKB); no rate means no charge |
| Public CKB testnet | Every feature runs end to end on Tsunagu's own testnet hub, including the apps API paid by an outside Fiber node (transactions in docs/TECHNICAL.md); push delivery is checked on the dev chain only |
| Receive limit | A new pocket can receive in one payment what the hub put on its side (1,000 CKB in the deploy; 200 on today's testnet hub until it switches); larger payments are refused before anything is charged |
| Stablecoin (RUSD) payments | **Not built**; all amounts are CKB |
| Provable holds | Need a ~20-line change to `fiber-lsp-sdk` (hash-only hold authorization), carried in this repo and not yet accepted upstream |

How it is built, where Fiber does the work, the security model and the evidence (tests and testnet
transactions) are in [docs/TECHNICAL.md](docs/TECHNICAL.md); what comes next is in
[docs/ROADMAP.md](docs/ROADMAP.md).

## Licence and credits

Third-party code and fonts are listed in [NOTICE.md](NOTICE.md). Fonts (Mochiy Pop One, Zen Maru
Gothic, Klee One) are subset and self-hosted under the SIL Open Font License; licences are in
`apps/web/app/fonts`.
