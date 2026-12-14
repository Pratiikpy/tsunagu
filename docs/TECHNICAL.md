# Tsunagu: technical breakdown

How Tsunagu is built, where Fiber does the work and why the product needs it, what the trust and
security model is and what it does not cover, and what has been proven. Decisions are cited as
ADR-n ([DECISIONS.md](DECISIONS.md)); the threat model is [SECURITY.md](SECURITY.md); proof a reader can check is in [evidence/](evidence/); every
unproven claim is in [NOT-VERIFIED.md](NOT-VERIFIED.md).

## 1. Architecture

```mermaid
flowchart LR
  subgraph Device["Each person's browser"]
    UI["Next.js pages"]
    PK["Pocket: fiber-lsp-sdk (Rust) as WebAssembly<br/>keys in IndexedDB, opened by a passkey"]
    W["CKB wallet (CCC: JoyID and others)<br/>signs the funding of a pocket"]
  end
  subgraph Server["Tsunagu's server"]
    API["Next.js API: payment requests, hash pool,<br/>receipts, tenant-call relay, chain-read proxy"]
    WK["Worker: reconcile, sleep idle pockets,<br/>deadlines, sweeps, notifications"]
    OR["Oracle: signs 'order X filled'"]
    DB[("PostgreSQL")]
  end
  subgraph Fiber["Fiber and CKB"]
    HUB["Tsunagu's hub: fnn v0.11.0-rc2<br/>hosted LSP, one tenant per pocket,<br/>watchtower"]
    CCH["Cross-Chain Hub + LND<br/>(Lightning; dev chain only)"]
    NET["Other Fiber nodes<br/>(e.g. public node bottle)"]
    CKB[("CKB chain")]
  end
  APP["An app or AI agent<br/>with its own Fiber node"]
  UI --> API
  PK -- "signatures, via the relay" --> API
  API -- "operator and tenant RPC" --> HUB
  WK --> HUB
  API --> DB
  WK --> DB
  API --> OR
  PK -. "chain reads, cross-checked<br/>with a public CKB node" .-> CKB
  W --> CKB
  HUB --- CKB
  HUB --- NET
  CCH --- HUB
  APP -- "HTTP 402, then send_payment" --> NET
```

- **The pocket** is each person's own channel signer: `fiber-lsp-sdk` from the Fiber v0.11.0-rc2
  tag, modified (NOTICE.md) and compiled to WebAssembly (2.6 MB). Its keys live in the browser's
  IndexedDB. Before any channel signature leaves the device it saves a recovery kit, encrypted
  under a passkey PRF key, so a lost phone can still settle the channel on chain to the owner's
  address. The browser checks the pocket's JavaScript and WebAssembly against SHA-256 hashes pinned
  in the app bundle before running them.
- **The hub** is a Fiber node running the hosted LSP service. Each pocket is a tenant with private
  channels to it: one CKB channel, and one per token (RUSD, wBTC) when used (ADR-96). The hub routes
  payments between pockets, and between pockets and the rest of the Fiber network.
- **The server** creates payment requests, keeps receipts and pages, relays a pocket's tenant calls
  with the pocket's own token, and proxies the pocket's read-only chain reads. It holds no channel
  keys. It does learn each payment's secret once that payment completes (§4).
- **The worker** reconciles every request and order against the hub, puts idle pockets to sleep,
  moves orders past their deadline, records when held money will come back (ADR-202), runs sweeps
  (keepsake mints, Lightning orders, liquidity, payment slots; ADR-203) and sends notifications.
- **The oracle** is a separate binary holding one key. It signs one statement per order: "order X
  reached its target by its deadline".

## 2. Where Fiber does the work, and why the product needs it

| Product feature | Fiber mechanism | Why Fiber, not a ledger or a card |
|---|---|---|
| **Money that waits**: group orders, goals, questions, commissions, bookings | **Hold invoices** with the payer's own hash (provable holds, §3). The payer's money is locked in the payer's channel, released to the creator only with the oracle's signature, or cancelled back to the payer | A payment that is locked but not sent, and released or returned by a condition, is what an HTLC is. Without it, "nobody's charged until the order fills" needs an escrow account someone holds |
| **Pockets for people who never ran a node** | **Hosted LSP tenants with external signing**: the hub runs each pocket's channel runtime, the browser holds the keys and signs every commitment | The pocket can receive while its owner is away (the hub buffers the payment, ADR-157) without Tsunagu ever holding a key that can spend it |
| **Instant payments**: treats, shop, unlocks, invoices, memberships, chapters, settle-up, split payouts, refunds | `new_invoice` on the payee's tenant with a hash from the payee pocket's pool, paid with `send_payment`, settled by the payee's pocket | A few seconds from tap to paid (3 to 6 s on the dev chain), at a 1% routing fee, for amounts too small for an on-chain transaction |
| **Payments between pockets and to outside nodes** | **Trampoline routing through the hub** (`trampoline_hops: [hub]`; pockets are private, so invoices carry the hub as their route hint) | Pockets need no channel graph of their own. Payments from outside nodes reach a pocket across the public network (evidence/public-network.md) |
| **Tsunagu's 1% fee** | The payer's routing budget (`max_fee_amount`, `max_fee_rate`), which Tsunagu's hub collects as its trampoline fee | The fee is paid inside the payment, not by a separate charge; an app's quote names both values so it never pays more than the price |
| **RUSD and Bitcoin** | **UDT channels**: a second channel per pocket in the token (`funding_udt_type_script`), invoices with `udt_type_script`. The app accepts each token opening with `accept_channel`, putting the hub's own tokens on the receiving side (ADR-24) | A dollar price and a Bitcoin balance in the same pocket, on the same rails |
| **Pay with Bitcoin Lightning** | Fiber's **Cross-Chain Hub (CCH)** swaps a BOLT11 payment into a wBTC payment to the pocket (sha256 pool hashes, ADR-93); take-out pays a Lightning invoice through the CCH | A fan with only a Lightning wallet can pay; either the creator is paid or the fan's wallet keeps the money. Dev chain and regtest only today (ADR-104) |
| **Opening a pocket** | `open_channel_with_external_funding`: the hub builds the funding transaction from the person's own wallet cells and the wallet signs only the witnesses. At least 200 CKB: Fiber sets 100 CKB aside for the closing cell | The money comes from the person's wallet straight into their own channel; Tsunagu never receives it |
| **Taking money out; a closed pocket** | Cooperative `shutdown_channel` to the person's own lock. After a hub **force close**, the pocket answers the hub's watchtower with its own settlement signature, to the exit script recorded at opening (ADR-152) | The money goes back on chain to the address it came from, with the transaction shown |
| **Apps and AI agents** | HTTP 402: the endpoint answers with a Fiber invoice; a retry with the preimage gets the answer (L402 pattern) | Pay per request with no account and no API key |
| **Unlocks, chapters, commission files** | The payment's secret derives the key that decrypts the content (Fiber's encrypted-data pattern), so paying is what opens it | No separate entitlement server to trust for the key |

## 3. Money that waits: provable holds

A group order must charge people only if it fills, and release their money otherwise, with no single
party able to take it early. Tsunagu builds Fiber's documented "provable condition" pattern:

1. Each joiner's pocket makes its own secret and holds the payment against its hash.
2. The joiner gives the organizer that secret encrypted so it opens only with the organizer's key
   **and** the oracle's Schnorr signature on the order's statement.
3. The oracle commits to its nonce when the order opens and signs only once the hub shows the order
   filled. The organizer's pocket then opens each pledge and settles. A pledge that doesn't open
   yields a blame proof anyone can check, and that joiner's money is released back.
4. An order that doesn't fill closes at its deadline (at most 12 days away, ADR-228) or when the
   organizer closes it early. The held money is released back to each joiner as soon as the
   organizer opens Tsunagu, or when the hold's own lock runs out at the latest (never more than 14
   days after joining, Fiber's cap). Nothing on the hub's side can release it sooner, because
   failing a held payment needs the organizer's signature (ADR-202). The joiner's pocket takes it
   in the next time the joiner opens Tsunagu. The joiner's screen shows the latest date.
5. Places are counted under a lock per order, so two people pressing Hold for the last place get
   one place between them (ADR-34).

Neither the organizer alone nor Tsunagu alone can settle a hold before the order fills, and Tsunagu
does not learn a joiner's secret before the payment completes. **Limit:** the organizer and Tsunagu
together could. Anyone can check that an order filled: the order page verifies the oracle's
signature in the reader's browser with the pocket's own Rust code.

This needs an addition to `fiber-lsp-sdk`, `authorize_hold_invoice` (about 20 lines), letting a
pocket authorize an inbound payment by hash without its preimage. The fork carries about 335
non-test lines in all: the hold authorization, bounded signer state with revocation archiving (store
format 7, about 300 lines), and the `snapshot` feature for recovery-only kits (NOTICE.md). None of it
has been reviewed or proposed upstream.

## 4. Trust model: what Tsunagu and its hub can and cannot do

Non-custodial, not trustless. In Fiber's own words, external signing alone does not make a hosted
service trustless (fiber `docs/lsp.md`).

- **Tsunagu can't spend your money.** Every channel signature comes from the person's own pocket.
- **The hub can pause a pocket by closing it on chain.** The money then waits a safety period (one
  epoch, about 4 hours on testnet), and the pocket signs it home the next time its owner opens
  Tsunagu, with the on-chain transaction shown (ADR-152; evidence/force-close.md). The hub does this
  by itself about 160 minutes before a held payment's lock expires while a party is away (T-4 and
  T-5, 8 Dec).
- **While a pocket stays closed longer than the safety period, its owner relies on the hub's
  honesty.** The hub is each pocket's only watchtower; Fiber rc2 gives a hosted pocket no revocation
  path of its own (ADR-154).
- **Tsunagu's hub and server learn a payment's secret once the payment completes.** Nobody can
  settle a hold or open a paid file before then; after a sale the operator could open that file
  (ADR-150). A kept unlock (ADR-107) and a file on a club post (ADR-224) are kept openable by
  Tsunagu on purpose, and the screens say so. A 402 preimage is a bearer proof also known to the
  nodes on the route.
- **A payment to someone who is away** waits at the hub up to 24 hours, less if the request
  expires sooner (an hour for most). If they don't open Tsunagu by then, it is released back to the
  payer.
- **If a condition isn't met, the money is released back to the payer; the payer's pocket takes it
  in the next time they open Tsunagu.** It never comes back "by itself" while the payer is away.
- **Pockets renew their own sign-in to the hub** (30-day tokens) whenever they are opened; a
  reminder goes out a week before it lapses (ADR-151).
- **The pocket checks the chain** through Tsunagu's proxy and cross-checks the reads its safety rests
  on with a public CKB node Tsunagu doesn't run; if that node is unreachable it trusts the proxy
  (ADR-153).
- **The hub sees** every payment's parties and amount.

## 5. Security model

The full threat model is [SECURITY.md](SECURITY.md) (draft 3, 11 Dec); this is its summary.

- **Keys.** Channel keys stay in the browser. The recovery kit is AES-GCM under a passkey PRF key,
  saved before every signature; a restored kit runs recovery-only and can only settle to the
  owner's address. Starting a recovery needs a fresh passkey check and revokes the lost device's hub
  token (ADR-212).
- **Server data.** Hub tokens are encrypted at rest (AES-GCM, `TOKEN_KEY`). Unlock, chapter and
  commission files are encrypted on the creator's device; the server stores ciphertext.
- **Sessions and step-up.** Passkeys only. Sessions end after 14 idle days and at most 30 days, in a
  `__Host-` cookie on https (ADR-210). Attaching a pocket, saving its kit and starting a recovery
  need a passkey check made in the same session (ADR-124); every payment and take-out asks for the
  passkey (ADR-159).
- **Web layer.** A strict Content Security Policy with per-request nonces; an origin check on every
  mutating request; per-client rate limits; a public deployment refuses to start without trusted
  proxy headers (ADR-125); uploads streamed under a cap with a per-creator quota (ADR-126, ADR-211);
  ownership checks on every private route.
- **Money paths.** A charge is recorded before the hub is called and each attempt is idempotent
  (ADR-122). The server refuses a payment the payee's pocket could not receive, counting held and
  promised payments, under a per-pocket lock (ADR-23, ADR-25). Held payments are capped per creator
  (ADR-123). The hub's own liquidity is capped per account and per day (ADR-121, ADR-217). The only
  transaction the server relays for a pocket is its fee-reserve sweep (ADR-217).
- **Hub access.** Each deployment makes its own RPC signing key pair; the operator token carries only
  the rights Tsunagu calls. The hub's RPC is never published; only its peer-to-peer port is.
- **Known limits.** The page code is served by Tsunagu, so a compromised server could serve a
  malicious page and new pins with it; reproducible builds and an audited client are the
  mitigation, not yet in place. A crowd of throwaway accounts can use up a day's hub contributions.
  The `elliptic` advisory in `@joyid/ckb` has no patched release. Early settlement by an organizer
  together with Tsunagu is detectable, not preventable.

## 6. Evidence

- **Unit and database tests:** 763 pass on `a6d301b` (core 391, pocket 97, payments 58, notify 50,
  web 78, db 26, gateway 23, worker 21, auth 17, oracle 2). The database tests run against PostgreSQL 17 on a
  fresh database with every migration applied.
- **End to end:** 81 spec files (about 158 tests) in `apps/web/e2e` drive real pockets in Chromium
  with a virtual passkey, on the dev chain and the public testnet, and check every amount against the
  hub or the chain. A spec marked dev-chain-only skips itself on testnet. Full regression on
  `2f8705e`, then the 16 failing files rerun on `a6d301b` after fixes: 80 of 81 files pass on phone
  and 81 of 81 on desktop. `recovery-rusd` is BLOCKED on the dev hub by fnn's watchtower signing
  limit (NOT-VERIFIED.md); it passed on 11 Dec.
- **Public testnet:** wallet funding, treats, take-out, adding money, group orders (filled, closed
  early, past the deadline), goals, questions, commissions, bookings, unlocks, the shop, invoices,
  memberships, splits, settle-up, chapters, stats, the stream overlay, a price in US dollars, the
  receive limit, lost-phone recovery and the apps API paid by an outside node, each by its spec on
  6 Dec; the three testnet journeys again on 10 Dec. Transactions: [evidence/testnet.md](evidence/testnet.md).
- **Across Fiber's public network:** [evidence/public-network.md](evidence/public-network.md).
- **A hub force close recovered by the pocket:** [evidence/force-close.md](evidence/force-close.md).
- **Release builds.** Lock times are checked against a release build of Fiber, where the minimum
  forwarding delta is 160 minutes rather than the debug build's one second; hold margins come from
  Fiber's trampoline formula (core rules, tested).
- **Load.** Ten people at once: exactly one wins the last unit of an item, nine are refused with
  nothing taken; ten simultaneous treats all land (p95 27 s; `e2e/load.spec.ts`, dev chain). More
  than ten at once and sustained load were not tested.
- **Accessibility and speed.** axe-core finds no serious or critical WCAG 2.2 AA issue on the
  screens in `e2e/a11y.spec.ts` and on every public page; `e2e/keyboard.spec.ts` claims a link and
  sends a treat with the keyboard alone. No real screen reader was used.
- **QA and audits:** [evidence/qa-and-audits.md](evidence/qa-and-audits.md).
