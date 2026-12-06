# Tsunagu: technical breakdown

Tsunagu is one personal link that takes every kind of payment a creator or a small community
needs, each settled over [Fiber](https://www.fiber.world/) directly between the payer's and the
payee's own channels. This document explains how it is built, where Fiber does the work, what the
security model is and what it does not cover, and what has been proven, with the evidence.

## 1. Architecture

```
 Browser (fan or creator)                         Tsunagu servers                     Fiber / CKB
 ┌───────────────────────────────┐   HTTPS   ┌──────────────────────────┐   RPC   ┌──────────────────┐
 │ Next.js pages                 │──────────▶│ Next.js API (app server) │────────▶│ Hub: fnn 0.11.0  │
 │ Pocket: fiber-lsp-sdk (Rust)  │           │  - payment requests      │         │ with hosted LSP  │
 │  compiled to WASM, keys in    │           │  - hash pool, receipts   │         │ (one tenant per  │
 │  IndexedDB, opened by passkey │           │  - chain reads (allowlist│         │  pocket)         │
 │ Wallet: CCC (JoyID) for the   │           │ Worker: reconcile, sleep │         └────────┬─────────┘
 │  one-time funding signature   │           │  idle tenants, push      │                  │
 └───────────────────────────────┘           │ Oracle: signs "filled"   │           CKB (testnet)
                                             │ PostgreSQL               │
                                             └──────────────────────────┘
```

- **The pocket** is the payer's and the payee's own channel signer. It is `fiber-lsp-sdk` from the
  Fiber v0.11.0-rc2 tag, compiled to WebAssembly (2.6 MB) and run in the browser. Its keys live in
  IndexedDB; a recovery kit is encrypted under a passkey PRF key before any channel signature leaves
  the device, so a lost device can settle the channel on chain to the person's own address.
- **The hub** is a Fiber node running the hosted LSP service. Each pocket is a tenant with a private
  channel to it. The hub routes payments between pockets and charges Tsunagu's 1% as its routing fee.
- **The app server** never holds keys or payment secrets. It creates payment requests, keeps
  receipts and pages, and proxies the pocket's tenant calls with the tenant's own token.
- **The worker** reconciles every request and order against the hub, puts idle tenants to sleep,
  and sends Web Push notifications.
- **The oracle** is a separate binary holding one key. It signs exactly one statement per order:
  "order X reached its target by its deadline".

## 2. Where Fiber does the work

| Feature | Fiber mechanism |
|---|---|
| Treats, shop items, unlocks, invoices, memberships, chapters, settle-up, split payouts | Instant payments: `new_invoice` on the payee's tenant with a hash from the payee pocket's pool, paid with `send_payment`, settled by the payee's pocket |
| Group orders, goals, questions, commissions, bookings | Hold invoices with the payer's hash (provable holds, §3): held in the channel, settled by the creator only with the oracle's signature, or cancelled to refund |
| Pay per chapter, unlocks, commissions | The payment's secret derives the key that decrypts the content (the official encrypted-data pattern), so paying is what opens it |
| Apps and AI agents | HTTP 402: the endpoint answers with an invoice; a retry with the preimage gets the result (L402 pattern) |
| Always-open sellers | A helper pocket (a second tenant) on a computer left on receives while the phone is away |
| Opening a pocket | `open_channel_with_external_funding`: the hub builds the funding transaction from the person's own wallet cells; the wallet signs only the witnesses |

## 3. Money that waits: provable holds

A group order must charge fans only if it fills, and refund them by itself otherwise, without any
single party able to release the money early. Tsunagu builds Fiber's documented "provable
condition" pattern:

1. Each fan's pocket makes its own secret and holds the payment against its hash.
2. The fan gives the creator that secret encrypted so it opens only with the creator's key **and**
   the oracle's Schnorr signature on the order's statement.
3. The oracle pre-commits its nonce when the order opens and signs only once the hub shows the
   order filled. The creator's pocket then opens each pledge and settles. A pledge that doesn't
   open yields a blame proof anyone can check, and that fan is refunded.
4. Unfilled orders reach their deadline and the holds are cancelled back to the fans.

Neither the creator alone nor Tsunagu alone can settle, and Tsunagu never learns a fan's secret.
**Limit:** the creator and Tsunagu together could. Anyone can check that an order filled: the
order page verifies the oracle's signature in the reader's browser with the pockets' own Rust code.

This needs one addition to `fiber-lsp-sdk`: `authorize_hold_invoice`, about 20 lines, letting a
pocket authorize an inbound payment by hash without its preimage. It is carried in this repository
(see NOTICE.md) and has not been proposed upstream.

## 4. Security model

- **Non-custodial.** Keys and payment secrets stay on devices. The database holds tenant tokens
  encrypted with AES-GCM, payment hashes, and records.
- **Web layer.** A strict Content Security Policy with per-request nonces, a cross-site request
  check on every mutating request, per-client rate limits on unauthenticated endpoints, a cap of 20
  open payment requests per payer, and ownership checks on every private route.
- **Content.** Unlock, chapter and commission files are encrypted on the creator's device; the
  server stores only ciphertext. The key reaches a buyer wrapped under their own payment secret,
  which their pocket learns only when the payment succeeds.
- **Outbound requests.** The worker sends push notifications only to the browsers' own push
  services (no request forgery), and chain reads go through a read-only allowlist.
- **Pocket code integrity.** The browser checks the pocket's JavaScript and WebAssembly against
  SHA-256 hashes pinned in the app bundle before running them; a changed byte is refused. CI checks
  the pins match the committed files.
- **Hub access.** Each deployment makes its own RPC signing key pair; the operator token carries
  only the rights Tsunagu calls (no dev, profiling, backup or cross-chain rights). The hub's RPC is
  never published; only its peer-to-peer port is.
- **Lost phone.** The recovery kit opens only with the person's passkey, restores in a mode that
  refuses every channel signature, and can only pay the pocket's balance to the address it was
  filled from. The server accepts a recovery only from the pocket's own root key.
- **Known limits.** The page code is served by Tsunagu, so a compromised server could serve a
  malicious page (and new pins with it); reproducible builds and an audited client are the
  mitigation, not yet in place.

## 5. Evidence

**Automated tests.** 190 unit tests across the packages (core rules 110, pocket runtime 31,
gateway 15, payments 9, auth 7, db 6, notify 6, worker 4, oracle 2), the Rust crates' own tests
(holds 12, plus the SDK's), and 39 end-to-end specs that drive real pockets in Chromium with a
virtual passkey authenticator, on a Fiber dev chain and on the public testnet, checking every amount
against the hub or the chain.

**Public CKB testnet** (Tsunagu's own hub, a release build of Fiber v0.11.0-rc2 with the LSP,
funded from the Nervos faucet):

- Two wallets filled 200 CKB pockets; a 5 CKB treat landed; the fan took 95 CKB out. Funding
  transactions `0x8e79c255…feed26` and `0xeb1487a5…0f36f4`; the closing transaction
  `0x13fbbbfb…9ba4ff` paid 194.99999472 CKB (95 + the 100 CKB reserve − 0.0000053 fee) to the
  fan's own wallet.
- A three-person group order: holds held with nothing reaching the creator, settled, creator
  +3 × 19.8 CKB and each fan −20 CKB on the hub.
- An encrypted unlock sold for 3 CKB (opened byte for byte) and a 10 CKB commission held,
  delivered with an encrypted file, paid on delivery and opened by the fan.
- Every other feature passes on testnet too: questions, goals, bookings, the shop, invoices,
  memberships, splits, settle-up, chapters, stats, the stream overlay, adding money, a price set in
  US dollars, the receive limit, and the apps API paid over HTTP 402 by an outside Fiber node with
  its own channel to the hub.

**Lost phone.** On the dev chain, a pocket holding 404.95 CKB is "lost" (the browser's pocket
storage wiped, only the passkey kept): the new device restores the kit recovery-only, the hub
force-closes, and the destination address gains the pocket's balance less a sub-0.01 CKB fee, read
from the chain. On the public testnet (6 Dec) the old pocket closed on chain and its owner's wallet
received 504.94998543 CKB: the 404.95 balance plus the 100 CKB set-aside, less a 0.0000146 CKB fee.

**Speed.** A treat takes 3–6 s from tap to paid on the dev chain; 21 treats in a row from one pocket
stay as fast as the first.

**Release builds.** Lock times are checked against a release build of Fiber, where the minimum
forwarding delta is 160 minutes rather than the debug build's ~1 second; hold margins derive from
Fiber's own trampoline formula (core rules, tested).

**Load.** Ten fans at once: exactly one wins the last unit of an item, nine are refused with
nothing taken, ten simultaneous treats all land exactly (p95 27 s).

**Speed and accessibility.** First-landing pages paint in under 1.5 s on a throttled mid-range
phone profile; axe-core finds no serious or critical WCAG 2.2 AA issue on 18 screens.

## 6. What is not done

| Item | Status |
|---|---|
| RUSD stablecoin payments | Being built (server side in place; the pocket's token channels in progress), proven on the dev chain's own xUDT because the testnet RUSD faucet is broken; all live amounts are CKB until it lands |
| Cash-out to local money | Not built: no partner route to build against |
| JoyID's own window on testnet | Built and tested with a CCC key signer on the same path; JoyID itself not yet run |
| Lost money held in an order, after a lost phone | Built; the dev-chain long run (the hold expires 8 Dec) is still out |
| Cross-device passkey recovery | Tested with one browser's passkey; real synced passkeys on two devices not yet |
| Push on a real phone | Built and tested against a stand-in push service; needs a hosted HTTPS origin |
| Hosting | A tested Docker deployment (deploy/); no public server yet |
| Upstream SDK change | Carried in this repository; not proposed to Fiber |
