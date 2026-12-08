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
| Always-open sellers | A helper pocket (a second tenant) on a computer left on receives while the phone is away. A pocket counts as present while it talks to the hub (25 s window) and reports itself away the moment its page is hidden, closed or left, so a sale is never sent to a phone that has just gone |
| Opening a pocket | `open_channel_with_external_funding`: the hub builds the funding transaction from the person's own wallet cells; the wallet signs only the witnesses. At least 200 CKB: Fiber sets 100 CKB aside for the closing cell (99 CKB occupied with the 58-byte commitment-lock args, plus 1 CKB shutdown fee) and the hub auto-accepts only openings that bring 100 CKB after that (`open_channel_auto_accept_min_ckb_funding_amount`). Smaller openings are refused by the app and its API before the hub sees them (`MIN_POCKET_FUNDING_SHANNONS`) |
| RUSD | A second channel per pocket in the xUDT token (`funding_udt_type_script`), beside the CKB channel. Invoices carry `udt_type_script`. Fiber auto-accepts a token channel with nothing on the hub's side, so the hub's RUSD whitelist entry has no auto-accept amount and the app accepts each opening with `accept_channel`, putting `HUB_POCKET_TOKEN_CONTRIBUTION` of the hub's own tokens on the pocket's receiving side (ADR-24) |

## 3. Money that waits: provable holds

A group order must charge fans only if it fills, and refund them otherwise without anyone having to
ask, without any single party able to release the money early. Tsunagu builds Fiber's documented "provable
condition" pattern:

1. Each fan's pocket makes its own secret and holds the payment against its hash.
2. The fan gives the creator that secret encrypted so it opens only with the creator's key **and**
   the oracle's Schnorr signature on the order's statement.
3. The oracle pre-commits its nonce when the order opens and signs only once the hub shows the
   order filled. The creator's pocket then opens each pledge and settles. A pledge that doesn't
   open yields a blame proof anyone can check, and that fan is refunded.
4. An order that doesn't fill closes at its deadline (or when the creator closes it early); the
   creator's pocket cancels each hold the next time it opens, and each fan's pocket signs the last
   step of its refund when it next opens. A hold is not released by its expiry alone (ADR-4): what
   happens when the creator never opens Tsunagu again, or a fan is away at settlement, is the T-4 and
   T-5 run on the public testnet (PENDING).
5. A group order takes no one past its target: its places are counted under a lock per order, so two
   fans pressing Hold for the last place get one place between them (ADR-34).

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
- **Receiving room.** The server refuses a payment the payee's pocket could not receive and counts every payment already promised but not yet in the hub's view of the channel, under a per-pocket lock, so two payments cannot be promised the same room (ADR-23, ADR-25; `e2e/not-enough.spec.ts`).
- **Recovery is proven by the chain.** A lost-phone recovery counts as done only when Fiber's settlement of the channel is over on chain: the server follows it forward from the commitment transaction, step by step through the transactions that spent each commitment cell, until a step leaves no successor cell under the commitment lock. What arrived is summed from those transactions alone, so a deposit from anywhere else never counts (ADR-35, which replaced ADR-26's backward walk). Until then the new device keeps signing, so the pocket's channel reserve and a hold that came back are claimed too. The walk is tested against the real testnet recovery, including a decoy under the same lock prefix (`packages/core`).
- **Pictures.** Shop photos and unlock covers are shrunk in the browser (covers blurred before upload, so the stored file cannot reveal the paid content), accepted only as JPEG or WebP by their bytes, at most 1.5 MB, and only on the owner's own blocks. They are stored unencrypted on the `media` volume; unlock files there are ciphertext.
- **Test wallets.** The funded QA wallet is served only when `QA_WALLET_KEYS` is set, never on mainnet, and on an https origin only when `QA_TEST_WALLETS_PUBLIC=1`. No automated test covers this guard.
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
  filled from. The server accepts a recovery only from the pocket's own root key. A settlement step
  that can't pay its own network fee (a hold that came back needs a second input) is shown, and the
  person can put CKB in the old pocket's fee reserve from their wallet; what isn't used is sent
  back to the same wallet when the recovery finishes.
- **Known limits.** The page code is served by Tsunagu, so a compromised server could serve a
  malicious page (and new pins with it); reproducible builds and an audited client are the
  mitigation, not yet in place.

## 5. Evidence

**Automated tests.** 294 unit tests passed when this was last run (7 Dec night): core rules 169,
pocket runtime 53 (3 more are live dev-chain tests that skip without a chain), payments 25, gateway
15, notify 10, auth 7, worker 7, db 6, oracle 2; the database-backed ones ran against PostgreSQL 17,
each on a fresh database with every migration applied. The Rust
crates' own tests (holds, the SDK and the chain crate) were not re-run for this count; their last
recorded results are in BUILD-LOG. There are 60 end-to-end spec files in `apps/web/e2e`. They drive
real pockets in Chromium with a virtual passkey authenticator, on a Fiber dev chain and on the public
testnet, and check every amount against the hub or the chain. A spec marked dev-chain-only skips
itself on testnet.

**Two independent audits** read the whole product against its requirements; their findings were fixed
and re-tested (commits 525c3cb to a062c3e, then ce14907). Among them: split payouts in RUSD were
invoiced in RUSD but paid from the owner's CKB channel, with the error hidden; the receiving room
promised to unpaid requests expired too early (ADR-25); a recovery counted unrelated deposits to its
destination (ADR-26); one-time purchases could be double-bought by concurrent requests; the QA wallet
could be served on a public https site. A third code audit (7 Dec evening) found, and these are fixed
with tests: a recovery could be marked done before the channel reserve or a returning hold was
claimed (ADR-35); one failed join left an order "partial" for ever (ADR-34); orders took joins past
their target (ADR-34); paid app requests skipped their receipt and split shares; a settle-up debt
could be paid twice by two taps at once; quiet hours ran on UTC, and sales had no push (ADR-36). The testing
around them also found that apps paid only half of Tsunagu's fee, because Fiber's default fee budget
is 0.5% (the quote now names `maxFeeAmount` and `maxFeeRate`, proven in `e2e/rusd-api.spec.ts`), and
that a testnet app picked up the dev chain's token as RUSD and crashed the pocket page (commit
77dbe11).

**RUSD** (dev chain, with the chain's own xUDT standing in for RUSD). Each spec reads the hub's
channel balances: `e2e/rusd.spec.ts` (fan -5 RUSD, creator +4.95 RUSD exactly, receipt and wall say
RUSD, 14.95 RUSD arrives on chain at the creator's wallet on take-out, the pocket's CKB channel
stays open), `e2e/rusd-blocks.spec.ts` (a group order of 2 x 2 RUSD fills and settles; one closed
early refunds exactly; a shop sale; a split share sent in RUSD; one RUSD channel per pocket and a 1
RUSD minimum), `e2e/rusd-flows.spec.ts` (goal, question, unlock, club, invoice, chapters) and
`e2e/rusd-api.spec.ts` (an outside node pays a RUSD quote and gets one answer per payment). **Open
finding:** in about 2 of 12 dev openings a RUSD pocket stalled at "not confirmed yet". The hub log
shows the hub aborting the opening after refusing its own funding transaction ("peer-added input has
the local funding source lock args"); the planning notes (ADR-27) trace it to a race in Fiber's
shared chain actor, from the source and the log's timing, not reproduced in a Fiber test. The first
retry (commit 82b35eb) waited for the pocket's channel to read Closed, which an aborted opening never
does (the pocket's half keeps waiting once its signed funding is submitted), so it could not fire;
the 18 of 18 RUSD passes after it met no abort. Since commit 98eeb28 both CKB and RUSD openings wait
on the hub's own failure record, a RUSD pocket replaces the failed opening, and each opening is tried
up to three times. The retry logic is tested against a stand-in pocket and hub record
(`e2e/rusd-open-retry.spec.ts`) and the replacement rule in `packages/pocket`
(`token-runtime.test.ts`); the abort cannot be caused on a real hub on demand, so the retry against
the real hub's abort is NOT VERIFIED.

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
- Every other feature in the list passes on testnet too (the specs of the same names, logs in
  `testnet/results/2026-12-06-*.log`): questions, goals, bookings, the shop, invoices, memberships,
  splits, settle-up, chapters, stats, the stream overlay, adding money, a price set in US dollars,
  the receive limit, and the apps API paid over HTTP 402 by an outside Fiber node with its own
  channel to the hub. **Not run on testnet:** RUSD, push delivery, the 21-payment timing run, and the
  pledge-refund edge case. The first full testnet run had 12 passed, 5 failed and 1 skipped; each
  failure was diagnosed and its rerun passed.

**Lost phone.** On the dev chain, a pocket holding 404.95 CKB is "lost" (the browser's pocket
storage wiped, only the passkey kept): the new device restores the kit recovery-only, the hub
force-closes, and the destination address gains the pocket's balance less a sub-0.01 CKB fee, read
from the chain. On the public testnet (6 Dec) the old pocket closed on chain and its owner's wallet
received 504.94998543 CKB: the 404.95 balance plus the 100 CKB set-aside, less a 0.0000146 CKB fee.

**Speed.** A treat takes 3–6 s from tap to paid on the dev chain; 21 treats in a row from one pocket
stay as fast as the first (`e2e/timing.spec.ts`).

**Release builds.** Lock times are checked against a release build of Fiber, where the minimum
forwarding delta is 160 minutes rather than the debug build's ~1 second; hold margins derive from
Fiber's own trampoline formula (core rules, tested).

**Load.** Ten fans at once: exactly one wins the last unit of an item, nine are refused with
nothing taken, ten simultaneous treats all land exactly (p95 27 s; `e2e/load.spec.ts`, dev chain,
run with `TSUNAGU_LOAD=1`). More than ten at once and a sustained load were not tested.

**Page speed and accessibility.** First-landing pages are measured on a throttled mid-range phone
profile (`e2e/speed.spec.ts`); axe-core finds no serious or critical WCAG 2.2 AA issue on the
screens in `e2e/a11y.spec.ts`, and `e2e/keyboard.spec.ts` claims a link and sends a treat with the
keyboard alone. No real screen reader was used.

## 6. What is not done

| Item | Status |
|---|---|
| RUSD on testnet | **Built, not run.** Proven on the dev chain's own xUDT only. The Stable++ testnet faucet fails for everyone (RUSD type script, error code 26), so no testnet RUSD could be obtained; the organizers confirmed the bug. The testnet RUSD script comes from Fiber's testnet config and has never been exercised. Mainnet RUSD is not configured |
| RUSD, parts without proof | A settlement paid from the fee reserve on chain (unit-tested only); settle-up in RUSD (it stays in CKB); a stalled RUSD opening against a real hub abort (see section 5). A lost phone's pocket holding CKB and RUSD is recovered through the app on the dev chain (`e2e/recovery-rusd.spec.ts`) |
| Cash-out to local money | Not built: no partner route to build against |
| JoyID's own window on testnet | Built and tested with a CCC key signer on the same path; JoyID refuses automated passkeys, so its window was never run |
| Money held in an order when the phone is lost | Built; the dev-chain long run (`e2e/recovery-holds.spec.ts`, the hold expires 9 Dec) has not finished. Putting CKB in the old pocket's fee reserve when a step needs it is built and unit-tested, not run end to end |
| Cross-device passkey recovery | Tested with one browser's passkey; real synced passkeys on two devices not run |
| Push on a real phone | Built and tested against a stand-in push service (`e2e/notify.spec.ts`, the waiting push end to end; every kind's content, windows and the person's choices in `packages/notify` tests); needs a hosted https origin |
| Hosting | A tested Docker deployment (deploy/); no public server yet |
| Hub receiving room on testnet | The testnet hub still adds 200 CKB per pocket; it switches to 1,000 CKB after the T-4/T-5 held-money experiment ends (about 9 Dec; ADR-23) |
| Upstream SDK change | Carried in this repository; not proposed to Fiber |
| Membership perks | Described by the creator, not enforced: there are no members-only posts |
| Editing a published group order or goal | Its description can be edited; its name, price, target and closing time cannot, by design: people hold money against the terms they saw (ADR-30) |
| Screen reader, mainnet | Not tested |
