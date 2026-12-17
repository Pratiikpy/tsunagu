# Tsunagu: decision records

> Copied from the project workspace for readers of this repository. Paths under `audit/`, `research/`, `qa/`, `testnet/` and `docs/` outside this folder name that workspace.

Each record gives the decision, why it was made, what was rejected, what would change it, and what is still unproven. Records are in numeric order; an amendment or a "built" note follows the record it changes. Numbers 68, 69, 77 to 79, 87 to 89, 127 to 139, 148, 149, 162 to 169, 178, 179, 186 to 189, 198, 199, 218 and 219 were never used. Evidence is cited by test name or file; `audit/`, `research/`, `qa/` and `testnet/` paths name the project workspace outside this repository, and the proof a reader needs from them is copied into `docs/evidence/`.

## ADR-1: One pocket design for fans and creators, as hosted tenants of our hub

- **Decision.** Every user's wallet is a hosted LSP tenant with keys in the browser, built on `fiber-lsp-sdk` compiled to WASM.
- **Why.**
  - It runs in a browser: 21 of 21 steps passed in the spike.
  - The module is 1.5 MB gzipped, against about 13.4 MB for the full browser node (`fiber-js`).
  - The hub can hold a payment for an offline user for a limited time.
  - One code path serves both roles.
- **Rejected.**
  - A full Fiber node in every browser (`fiber-js`): heavier, must stay online, and needs special page headers.
  - A custodial wallet: it breaks the product's central claim.
- **Would change it.** T-1 failing (two tenants cannot pay each other), or a breaking change in the v0.11 final release.
- **Unproven.** Pockets on real phones and with passkeys synced across devices (only Chrome's virtual authenticator was used); the memory cost of an awake pocket runtime on a hub (ADR-19).

## ADR-2: Tsunagu runs its own hub and LSP

- **Decision.** We operate the Fiber node that all pockets connect to.
- **Why.** The organizers state there is no shared public LSP for this hackathon and that teams should run their own Fiber service. It also gives new users receiving room from the first minute, which is the cold-start answer.
- **Cost.** Our capital is locked as liquidity (PRD §1.2 (workspace: `PRD.md`)), and users depend on us for availability.
- **Would change it.** A reliable public LSP that pockets can choose instead. The design keeps the hub's public key as configuration so that this stays possible.
- **Unproven.** The hub's liquidity and availability beyond the testnet runs (ten fans at once in e2e/load.spec.ts, 30 joiners on one order); mainnet.

## ADR-3: The hub and chain are the source of truth for money; the database is a cache

- **Decision.** No money status is written without a hub read stored as evidence. A reconciliation job compares the two continuously.
- **Why.** In past projects, interfaces showed states the system did not have. Here a wrong "Paid" or "Refunded" is the worst possible defect.
- **Rejected.** Trusting client reports or webhooks alone.
- **Unproven.** That no screen ever shows a money state without a hub read. The e2e specs check balances on the hub for each feature, but nothing enforces the rule automatically.

## ADR-4: The application ends every hold explicitly

- **Decision.** At a deadline the creator's pocket cancels each hold. Nothing relies on expiry.
- **Why.** Tested: a hold was still locked 220 minutes after creation, long past its invoice's 120-second expiry and its 160-minute final expiry delta (t8 B).
- **Consequence.** The creator's pocket must come online within the grace period after a deadline, so the design keeps one day of grace inside the 14-day maximum lock. What happens if the creator never returns is under test (T-4).
- **Unproven.** What happens when the creator never returns, and when a fan is offline at settlement: T-4 and T-5 are still running on the public testnet (BUILD-STATUS).

## ADR-5: Who holds the secret that releases held money

- **Decision (the founder, 4 December 2026): build the strongest design.** The product ships the provable-condition hold described below, so that neither the organizer alone nor Tsunagu alone can release held money early. The simpler design, in which the creator's pocket generates and holds each secret, is the fallback only if T-14 proves the stronger one impossible on Fiber v0.11, and in that case the tagline must change.
- **The simpler design, for reference.** The creator's pocket generates and holds each hold's secret. Tsunagu's servers never see it.
- **Why.** If the hub operator knew a secret, it could collect from the fan and let the creator's side expire, which would take the money. Keeping secrets away from Tsunagu is what makes the product non-custodial.
- **The honest limit.** A creator holds the secrets, so a dishonest creator could settle before the target is reached. Tsunagu can detect and publish this, but cannot prevent it. Fans already trust the organizer to deliver the goods, so this does not add a new trusted party. It does mean the promise must be worded accurately: **refunds happen by themselves when an order does not fill, and Tsunagu can never take the money.** The phrase "refunds that don't need trust" overstates version 1 and must not be used as written.
- **The design to ship: a provable condition.** Fiber's own documentation describes holds whose secret is encrypted so that only an oracle's signature on a specific outcome can reveal it ([game payment patterns, tier 3](https://github.com/nervosnetwork/fiber-docs/blob/main/content/docs/build/gaming/payment-patterns.mdx)). Adapted to a group order:
  1. Each fan's pocket generates the secret, and the creator's hold uses the fan's hash.
  2. The fan gives the creator the secret encrypted twice: to the creator's key, and to Tsunagu's signature on the statement "campaign X reached its target by its deadline".
  3. Tsunagu signs that statement only when the target is reached.

  Then neither the creator alone nor Tsunagu alone can settle, and Tsunagu still never learns a secret.
- **Result of the proof (4 December, provable-holds-spike.md (workspace: `research/provable-holds-spike.md`)).**
  - **Unmodified SDK (v0.11.0-rc2): not possible.** A pocket refuses to hold a payment whose secret it does not know ("TLC has no local payment authorization").
  - **With a 20-line SDK addition (`authorize_hold_invoice`, in a local fork): PASS, 3 of 3 browser runs** on Fiber's dev chain. The fork passes all 82 of the SDK's own tests.
    - The creator could not settle before Tsunagu signed.
    - Tsunagu's signature without the creator's key opened nothing.
    - Tsunagu never held a fan's secret.
    - An honest hold settled with exact balances.
    - A fan who sent a bad ciphertext was caught with a blame proof anyone can check, and was refunded.
  - **Still true after the proof:**
    - Tsunagu and an organizer *together* can release early.
    - "Filled" is not yet independently verifiable.
    - A bad ciphertext cannot be detected when the fan joins, so fake pledges could make a campaign look full until it settles.
- **The plan that follows.**
  1. **Do not publish the change for now** (the founder, 4 December). Revisit only after the full build is complete. Any upstream proposal needs his approval first.
  2. Ship the provable design on the fork for the testnet product, disclosed as such in the submission.
  3. Keep the simpler design as the fallback build if upstream rejects the change.
  4. Make "filled" checkable by publishing each campaign's joiner commitments and the oracle signature, so anyone can verify them on the campaign's public receipt.
- **Accurate wording for users:** "Nobody can take your money. It's released only when the order fills, and comes back by itself if it doesn't." The stronger "neither alone" sentence is for the technical write-up, together with its stated limits.
- **Unproven.** Upstream acceptance of the SDK change (it has not been proposed); the 30-joiner order's per-fan balance check (its rerun is pending, BUILD-STATUS). The creator and Tsunagu colluding remains possible by design.

## ADR-6: Sellers who need to be always open run a helper

- **Decision.** Round-the-clock selling (unlocks, chapters, pay-per-use) uses an optional helper that the creator runs on their own machine, with a signing policy. **The helper is a separate pocket with its own key**, linked to the same page; the creator assigns blocks to it. It is never a second copy of the phone's key, because two devices signing with the same key risk reusing a signing nonce, which can leak the key ([SDK README](https://github.com/nervosnetwork/fiber/blob/v0.11.0-rc2/crates/fiber-lsp-sdk/README.md)).
- **Why.** Every incoming payment needs the creator's signature, and phones are not always online.
- **Rejected.** Tsunagu running the signer for creators, because that would give Tsunagu the ability to sign for them.
- **Consequence.** Without a helper, sales made while the creator is away are Waiting and complete on return, or return to the fan after the hub's limit.
- **Unproven.** Sealing unlock keys on a helper that runs on a different computer than the phone (ADR-22).

## ADR-7: Messages travel through the application, not inside the payment

- **Decision.** A tip's note is sent to the API with the payment request and published when the payment is confirmed.
- **Why.** Tested: the receiving node stores custom records but exposes no RPC to read them (T6), and hosted tenants cannot receive invoice-less payments.
- **Unproven.** Nothing open; revisit if Fiber adds an RPC that reads custom records.

## ADR-8: Memberships are approved each period

- **Decision.** No automatic recurring charge. The member approves each renewal with one tap.
- **Why.** Fiber has no recurring-payment primitive, and a pocket must sign each payment. An "automatic" charge would need a signer that pays without the user, which contradicts the product's safety model.
- **Unproven.** Whether people complete a monthly approval in practice: no real user has been observed. The renewal push is built and no spec sends it.

## ADR-9: Prices are shown in the creator's currency and paid in a stablecoin or CKB

- **Decision.** Store prices in a display currency. Quote the payment asset per request, and show the rate and its source on the receipt.
- **Why.** Users think in local money. The UX study found users misjudging costs when only crypto units were shown.
- **Since decided.** The rate source is CoinGecko (first amendment below); creators price in twelve currencies (second amendment); RUSD is built (ADR-24).
- **Unproven.** Stablecoin payments on testnet: the Stable++ faucet (T-10) blocks them, so they have run on the dev chain only.

## ADR-9, amended (5 Dec): prices are set in CKB and shown in the viewer's own money

**What is built.** Creators set prices in CKB. Every amount a buyer decides on (the treat total, a shop total, an order's price, an unlock, a question, a membership, a chapter, a bill, a debt) and the pocket balance also shows its value in the viewer's own currency, picked from their browser's region or chosen on the pocket screen. Rates come from CoinGecko's public price endpoint, fetched by the server with no user data, cached ten minutes, kept up to a day if the source is down, and never invented: with no rate, no local figure is shown. Each payment stores the rates in force when it was asked for (`payment_requests.quote`), and its receipt shows what it was worth then, at that source's rate.

**What was not built then, and why.** (Built the next day for single-buyer blocks: see the next amendment.) Creators setting prices in their own currency, converted to CKB per payment. A held payment (group order, goal, question) is fixed in CKB at join time, so a price that floats with the rate would make joiners of the same order pay different CKB amounts and break "everyone is charged together". It needs a design decision (fix the CKB price at publish time, or re-quote at join with a band) and is recorded as open. Stablecoin payments (RUSD) were not built at this point; ADR-24 built them, on the dev chain only (the Stable++ faucet, T-10, blocks testnet).

## ADR-9, amended again (6 Dec): creators may price single-buyer blocks in their own currency

**Decision.** A tip jar, unlock, shop item (and its delivery fees), membership, story chapter, request (question, review, booking) and app access may be priced in one of twelve currencies instead of CKB. The block keeps the amounts as entered (`config.local`: currency and minor units per field). Each payment converts at the rate in force when it is asked for, rounding up to the shannon so the creator never receives less than their price. A request's CKB price is fixed when its hold starts, because one asker holds one amount.

**Why only these.** Group orders and goals stay in a fixed CKB price (or a fixed RUSD price, ADR-24): every joiner of one order must be charged the same CKB, and a floating price would break that (the reason the 5 Dec amendment left this open). A creator who wants a local price there sets the CKB figure the editor shows as today's equivalent.

**Failure behaviour.** With no rate (source down for more than a day), a locally priced block refuses to charge with a 503 and says why; it never charges at an invented or stale rate. A fixed-amount tip jar accepts the chosen amount within 3% of today's conversion, since the page may have rendered before the rate refreshed; outside that band the tip is refused with the amounts on offer.

**Proven.** e2e/local-price.spec.ts: a tip jar priced in dollars charges today's CKB for it, and the hub credits the creator the price less 1% (dev chain and testnet, 6 Dec). **Not verified.** A local price on a group order or goal, which are kept in a fixed CKB or RUSD price by design.

## ADR-10: Build on fnn v0.11.0-rc2, pinned

- **Decision.** Use the release candidate, because the hosted LSP exists only there.
- **Risk.** Its notes warn of breaking changes and say not to use it on mainnet.
- **Mitigation.** Pin the version, wrap all hub access in the gateway, and re-run TEST-PLAN.md (workspace: `docs/TEST-PLAN.md`) §1–2 on every new release.
- **Unproven.** Behaviour on Fiber's final release and on mainnet.

## ADR-11: Version 1 scope of taking money out

- **Decision.** Taking money out closes the pocket's channel and returns everything on-chain to the user's CKB address.
- **Why.** It needs no trust and no extra service. A partial withdrawal would need a swap service, which is a later feature.
- **Consequence.** The interface explains that taking money out also removes the pocket's receiving room until it is funded again.
- **Unproven.** Take-out of RUSD on testnet (dev chain only); a partial withdrawal is not built.

## ADR-12: Technology choices

| Choice | Reason |
|---|---|
| TypeScript across web, API and worker | One language, shared domain types and state machines |
| Next.js | Server-rendered public pages (fast first load, shareable previews) and an app shell for signed-in screens |
| PostgreSQL | Relational integrity for orders and participants; one store for data and the job queue |
| Rust pocket core with wasm-bindgen | The SDK is Rust. One codebase serves the browser (WASM) and the helper (native) |
| CCC with JoyID | The official CKB dApp connector, and the passkey wallet the hackathon's own platform uses |
| Playwright | Multi-party end-to-end tests with isolated browser contexts |
**Unproven.** CCC with JoyID's own window: JoyID refuses automated passkeys, so the window was never run (BUILD-STATUS T-8).

## ADR-13: No key backups; recovery is the money returning on-chain

> **FALSIFIED by T-17 on 4 Dec.** After a force-close, the pocket's share can only be settled with the pocket's own key, so a lost device without a backup loses its balance. Replaced by ADR-14; see BUILD-LOG 2026-12-04.

- **Decision.** Tsunagu does not offer backups of the pocket key or signer state, and never has two devices signing for one pocket.
- **Why.** The SDK warns that restoring out-of-date signer state can reuse a nonce and leak the channel key. A backup is out of date after the next payment, so any backup feature would be a trap.
- **What recovery means instead.**
  - The account and page are tied to the user's passkey, which the device platform already syncs.
  - If the device is lost, the user signs in on a new device and sets up a new pocket.
  - The old pocket's balance returns to the user's CKB address when its channel is closed from the hub's side after the protocol's waiting period. The CKB wallet (JoyID) is recovered by its own passkey.
  - Money held for open orders at that moment returns to the payers.
- **Assumed (T-17).** That a pocket whose device is gone is closed from the hub's side and that the user's balance arrives at their CKB address, with the time and cost recorded.
- **Consequence.** The interface has no "back up your key" screen. It has "If you lose this phone" and "Move to a new phone" instead.

## ADR-14: A recovery kit that can only settle, saved before every signature

- **Decision.**
  - Each pocket keeps an encrypted recovery kit on our server: root secret + signer-store entries + session map, AES-GCM under a key from the user's passkey (WebAuthn PRF).
  - The pocket saves a fresh kit **before** every channel signature leaves the device, and does not send the signature until the save is acknowledged.
  - A kit restored on another device runs in **recovery-only** mode. It refuses every channel (MuSig2) signature and can only sign on-chain settlement of a force-closed channel, to the user's own CKB address.
- **Why.**
  - T-17 showed that after a force-close the pocket's share can only be settled with the pocket's own key. Without a backup, a lost phone loses its balance (ADR-13 falsified).
  - The SDK's warning against restoring stale signer state is about MuSig2 nonce reuse during channel operation. Recovery-only mode never does channel operation, so a kit can never reuse a nonce.
  - A stale kit fails closed: it cannot verify the broadcast commitment's lineage (tested). Write-ahead saving keeps the kit current.
- **Proven on the dev chain (4 Dec):**
  - Online control: the pocket settled to the user's address after a hub force-close (+509.99998543 CKB, 13 s).
  - Lost phone with the kit current: device B restored and claimed +509.99998543 CKB in 11 s. The restored wallet refused channel signing.
  - Stale kit (one payment behind): claimed nothing; refused with "not a commitment descendant".
  - Write-ahead kit across a later payment (8 saves): claimed the full +519.99998543 CKB in 12 s.
- **Since then:** the production IndexedDB store is in use (T-3; e2e/recovery.spec.ts); kits are gzip-compressed (median 35 KB, largest 94 KB, measured on real kits); a hold still pending at the moment of loss is covered by the finding under "ADR-14, built" below.
- **NOT VERIFIED:**
  - Passkey PRF with real synced passkeys on two devices (the tests use Chrome's virtual authenticator in one browser).
  - Held money coming back after a lost phone once its hold expires (long run, e2e/recovery-holds.spec.ts, ends 8 Dec).
  - Recovering a pocket that holds RUSD through the app.
- **Consequence:**
  - The UI gains "Your pocket is backed up to your passkey" and "Recover my pocket" on a new device.
  - The server stores ciphertext only. A server breach alone cannot spend; the attacker would also need the user's passkey.

## ADR-14, built (6 Dec): the lost-phone flow in the product

- **Flow.** Opening the pocket on a device with no local pocket, when the account has one, shows "Your pocket is on another phone" instead of failing. "I lost that phone" leads to a confirmation that names what happens (closed for good, money to the wallet it was filled from, after the safety wait, waiting payments go back to their senders). The kit opens with the passkey, restores recovery-only, and the server re-registers the same tenant and has the hub force-close. The page then answers the watchtower each round until the money arrives.
- **The kit carries the destination.** Kits now hold the exit script and channel id (payload v2, inside the encryption). Older kits are refused with a way forward (use the old phone) rather than guessing an address.
- **Only the key holder can trigger it.** The server accepts the recovery registration only if its root key matches the pocket's, and the hub verifies that key's signature; a stolen session alone can't close anyone's pocket.
- **Done means the chain agrees.** The old pocket is marked closed when the destination holds the recovered balance on top of its starting capacity, read by the server itself.
- **Testnet.** Recovery pins Fiber's deployed contract cells (type-id cells resolved on chain, ckb_auth by out point and code hash), each verified live in WASM (`configureDeployed`), since testnet's contracts are not in genesis.
- **Safety wait.** One epoch by Fiber's default: about 4 hours on testnet and mainnet. The page states the expected time and that the person can leave and come back to tap Continue.

**Finding (6 Dec, ADR-14 recovery with a hold open).** The dev long run showed the pocket's own 400 CKB did not come back after the safety wait while a 12 CKB hold was still pending. Fiber's watchtower (fiber-lib `watchtower/actor.rs`, `all_tlcs_expired`) releases the local balance of a force-closed channel only when no pending payment remains, so everything returns together once the hold runs out. The recovery screen and the design screen now say so and give the hold's expiry as the time. The long run continues to the expiry (8 Dec 01:04 UTC) to prove the money then arrives.

## ADR-15: Product repository and toolchain

- **Decision.** The product lives in its own git repository at `tsunagu/`, apart from the research workspace. It is a pnpm monorepo laid out as LLD §1.
- **Versions** (current releases, checked against npm and their peer ranges on 5 Dec):
  - TypeScript 6.0.3 (not 7.0.2, because typescript-eslint 8.74.0 supports below 6.1), ESLint 10.16.0, Vitest 5.1.2.
  - Next.js 16.5.0, React 19.3.1, drizzle-orm 0.45.4 with pg 8.23.1, @simplewebauthn 14.x, zod 4.6.7.
- **Database.** PostgreSQL 17 in Docker for development (`127.0.0.1:55432`).
  - Money columns are `numeric(39,0)` read as bigint, so a u128 fits.
  - The database itself enforces handle format, positive amounts, deadlines on holds, the 13-day campaign window and the 280-character message limit.
- **Why.** The workspace holds research, references and large media that must never ship. A clean repo can be made public as is.
- **Unproven.** The CI workflow (`.github/workflows/ci.yml`) has never run on GitHub because nothing is pushed.

## ADR-16: Adding money moves the pocket to a bigger one

- **Decision.** "Add money" closes the pocket's channel and opens a new, bigger one in the same flow. The user approves one funding payment from their wallet, sized for the old balance plus what they add. A pocket never holds two channels at once.
- **Why not a second, top-up channel.** Checked against Fiber v0.11.0-rc2 source (`crates/fiber-json-types/src/payment.rs`, `fiber/graph.rs`):
  - `send_payment` has no way to choose the outgoing channel. Pathfinding prefers the channel with the most outgoing liquidity, but that is a preference, not a guarantee.
  - The pocket authorizes each outgoing payment on one channel. Authorizing the same payment on two channels would let the hub add a second payment on the other channel after the first settles, and claim it with the now-known preimage. That is theft of one payment.
  - Authorizing on one channel only means a payment fails whenever Fiber picks the other channel. Retrying on the other channel leaves the first authorization open, which is the same theft window.
- **Consequence.**
  - Adding money waits until nothing is moving through the pocket, as taking money out does.
  - The old balance passes through the user's own wallet address for a few minutes and costs two small network fees.
  - It needs no protocol change. A true top-up needs either channel splicing in Fiber or a first-hop channel choice in `send_payment`. Revisit if either ships.
- **Proof.** End-to-end on the dev chain: see BUILD-LOG for the run that moves a pocket from 400 to 600 CKB.
- **Unproven.** Adding money from a JoyID wallet's own window; a RUSD pocket adds RUSD as its own channel (ADR-24) rather than moving.

## ADR-17: Group orders run at most 12 days

- **Decision.** A group order's deadline is at most 12 days away, not 13.
- **Why (checked in Fiber v0.11.0-rc2 source and a failed run).**
  - A fan's hold must lock for the time to the deadline, plus a day of grace for the creator to settle or cancel, plus what the trampoline route adds: 3 × 4 h plus a random reserve of up to 4 h, so 18 h is budgeted.
  - Fiber refuses any payment whose lock exceeds 14 days. 13 days + 1 day + 18 h is over that limit; 12 days fits.
- **Consequence.** The new-order screen offers 3, 5, 7 or 12 days. The database still enforces the looser 13-day window; the application rule is the stricter one.
- **Unproven.** An order run end to end to its 12-day deadline: the specs use 3-day and 5-day deadlines. The 12-day limit follows from Fiber's source and a failed 13-day run.

## ADR-18: Goals and reply-or-refund reuse the provable hold

**Decision.** A funding goal is a campaign that fills on the amount held (fee included) instead of on head count; supporters choose a share from the creator's minimum. A paid question is its own one-person campaign: the oracle pre-commits a nonce for it when the question is asked, the asker holds the price against a secret sealed to the creator's pledge key, and the oracle signs only after the creator's answer is stored. The creator's pocket then opens the pledge and settles. Unanswered by the deadline, the hold is cancelled by the same pocket duty that refunds expired group orders.

**Why.** One mechanism (ADR-5) for every "charged only if" block keeps the security argument in one place: no party alone can take held money. A per-question campaign keeps each asker's money independent of every other question.

**Limits, stated.** The oracle attests that an answer exists, not that it is a good one; a creator could post a useless answer and be paid. The answer is shown to the asker in full and cannot be edited after it is given, and a rating ("Was this helpful?") is planned so a pattern is visible. Question expiry (refund after the deadline) uses the deadline duty proven for group orders; a question-specific expiry run is NOT VERIFIED, because the shortest answer window is one day.

## ADR-19: Size the hub for concurrent holders

**Finding (2026-12-05, dev chain).** Fiber's hub refuses to put a pocket's runtime to sleep while it has an active TLC ("hosted tenant runtime is busy: … 1 active TLCs"), and it keeps at most `LSP_MAX_ACTIVE_TENANTS` runtimes awake (default 64, `crates/fiber-lib/src/lsp_config.rs`). Every held payment (a group-order joiner, a goal supporter, a question asker) therefore holds one awake runtime until it settles or expires, for up to 12 days. On the dev hub, 63 leftover holds from earlier test orders filled the limit and new pockets could not be set up.

**Decision.** Tsunagu runs its own hub (as the organizers advise) with the limit sized to concurrent holders plus active users; the dev hub uses 512. The idle sweep reads the hub's own list of awake runtimes (`lsp_list_tenants`) instead of trusting our last-eviction flag, because any read with a pocket's token wakes its runtime again. Registration answers "busy, try again in a minute" (503) instead of failing opaquely when the limit is reached.

**Consequence.** A shared public hub with the default limit could not carry real group orders: 64 holders across everyone would block new users. This is a capacity and cost line for production (memory per awake runtime is NOT VERIFIED and must be measured before launch), and a reason not to depend on a third-party hub.

## ADR-20: Unlock keys travel with the payment's own secret

**Decision.** An unlock's file is encrypted in the creator's browser (AES-256-GCM in 1 MiB chunks; each chunk authenticates its index and whether it is last, so reordering or truncation is refused). Its content key is stored only sealed: once under the creator's passkey kit key (her other devices can reopen it), and once per unused pooled payment hash under HKDF(that hash's secret). The creator's pocket seals new hashes each time it is open. A purchase uses a pooled hash that already carries this file's sealed key; paying reveals the secret to the fan's pocket, which opens the key and decrypts in the browser. The server stores and relays only ciphertext and sealed keys, and gives a sealed key or file only to the creator or a paid buyer.

**Why.** Paying and opening are the same event, with no trusted delivery step in between: a creator cannot take the money without the fan learning the key, and Tsunagu cannot open the file.

**Limits, stated.** Fans can buy while the creator is away only while her pocket has sealed, unused hashes (refilled whenever she opens it). The opened key is remembered in the browser's local storage; on a new device the fan's pocket reads the payment's secret from its own payment record (NOT VERIFIED across devices yet). Files are decrypted whole in memory (100 MB cap), not streamed. A replaced file's old ciphertext is not yet deleted from storage.

## ADR-21: Split shares are sent as ordinary payments

**Decision.** When a sale on a split block lands, each collaborator's share is recorded as floor(net × basis points / 10,000) of what reached the owner, and the owner keeps the remainder (so the parts add up exactly). The owner's pocket sends each share as its own payment the next time it is open: the share waits, never blocks the others, and is retried if a payment fails or expires. Shares already recorded keep the split they landed with; editing the split applies to later sales.

**Fee, stated.** Tsunagu's 1% fee is the hub's routing fee, charged on every payment that crosses it. A share is a payment, so the owner sends exactly the share and the collaborator receives it less 1%; the split receipt shows both figures. Sending shares fee-free would need the hub to waive its routing fee for payments it recognises as shares; that is not built.

**Why not pay collaborators directly from the buyer.** A Fiber payment has one payee, and multi-part payments are off for hosted invoices, so the buyer cannot pay several people in one step; the owner's pocket must forward.
**Unproven.** A collaborator whose pocket is offline when the share is sent. RUSD shares are proven since the 7 Dec audit fix (e2e/rusd-blocks.spec.ts, "a RUSD split").

## ADR-22: The helper is a second pocket, and apps pay per request over HTTP 402

**Helper.** A creator can run a second pocket (role `helper`) on a computer she leaves on. It keeps its own keys and state, its own payment slots (`hash_pool.pocket_id`) and its own recovery kit; every pocket request carries its role (`x-pocket-role`), so the server knows which pocket is talking. Every instant sale is created through one function (`lib/charge.ts`), which picks the receiving pocket: the phone's when it is connected, otherwise the helper's when it is connected, otherwise the phone's (the payment then waits for her, as before). The chosen pocket is recorded on the request (`payment_requests.payee_pocket_id`) and the reconciler reads that pocket. Holds (group orders, goals, questions) stay on the phone: only it holds the pledge key. The helper only receives; its money is taken out to her wallet from the helper page.

**Apps and agents.** `GET /api/x/<handle>` without payment answers 402 with a Fiber invoice for one request (and a `WWW-Authenticate: Payment` header). The app pays from its own Fiber node and repeats the call with `Authorization: Payment <preimage>`. Only the payer learns the preimage, and only once the creator's pocket settled, so it proves payment; each proof is accepted once. With neither the phone nor a helper connected, the endpoint answers 503 with Retry-After rather than issuing an invoice nobody can settle.

**Verified** on the dev chain by e2e/helper-api.spec.ts: dev node 3, a Fiber node outside Tsunagu with its own channel to the hub, pays 0.1 CKB per request; the request is routed to the helper; the helper receives exactly 0.099 CKB; the proof is refused on reuse (409) and a made-up one is refused (401).

**Not verified.** Sealing unlock and chapter keys on the helper assumes the creator's passkey gives the same PRF output on both devices, which synced passkeys do; it was exercised only with the helper in the same browser as the phone's pocket.

## ADR-23 (6 Dec): refuse a payment the payee's pocket can't receive, and name the limit

**Finding.** A pocket can receive only what the hub put on its side of it: about 400 CKB on the dev hub and 200 CKB on the testnet hub. At today's rate ($0.0018 per CKB) that is $0.36 on testnet. A $0.50 tip (270 CKB) on testnet failed after the fan pressed Send, and the screen said the creator "didn't receive it".

**Decision.** Before any charge, the server reads the payee's own channel view (their tenant token, `list_channels`) and refuses an amount above what the hub holds on their side, with the limit in plain words; nothing is charged and no request is made. Instant payments, holds (group orders, goals, requests) and the apps API all check. If the hub can't answer, the payment proceeds as before rather than blocking on a read.

**Open (product and liquidity).** The limit itself is the hub's per-pocket contribution (`--fiber-auto-accept-channel-ckb-funding-amount`), and the hub gives the same amount to fans, who never need it. Raising it costs hub liquidity for every pocket. Options: a larger contribution for creator pockets only (needs per-tenant accept amounts, not in v0.11), topping a creator up when they near the limit (a second channel or a splice), or Fiber's just-in-time liquidity (community PR #1766, unreleased). Decided below.

**Decided (6 Dec, ADR-23 continued).** The hub adds **1,000 CKB** to every pocket (`--fiber-auto-accept-channel-ckb-funding-amount 100000000000`), up from 200 on testnet: a new creator can take about $1.80 in one payment at today's rate, enough for real tips, unlocks and shop items in the demo and early use. The up-front refusal stays for anything larger. Why this over the alternatives: it works with Fiber v0.11 as released (no per-tenant accept amounts, no splicing, no JIT liquidity yet), it costs nothing on testnet, and on mainnet the hub's liquidity comes back whenever a pocket closes. Fans get the same contribution because Fiber can't tell them apart at accept time; that idle liquidity is the price until JIT liquidity (PR #1766) or creator-only top-ups exist, which replace this. Applied to the deploy default now; the testnet hub changes after the T-4/T-5 run ends (about 9 Dec), so a restart can't confound that test. The hub was funded with about 80,000 more testnet CKB for it. **Unproven.** The 1,000 CKB setting has not run on testnet: the testnet hub still adds 200 CKB per pocket until the T-4/T-5 run ends.

## ADR-24 (6 Dec): RUSD pockets, and the hub's tokens on each one

**Finding.** Fiber auto-accepts a token channel with nothing on the acceptor's side (fiber-lib `fiber/network.rs`, ChannelInitializationV2: `funding_amount: 0` for a UDT). With auto-accept on, every pocket's RUSD channel would have no receiving room: a creator could never be paid in RUSD.

**Decision.** The hub's `udt_whitelist` entry for the token has no `auto_accept_amount`, so a pocket's token opening waits in the hub's pending list. The app's server accepts it with `accept_channel` and `HUB_POCKET_TOKEN_CONTRIBUTION` of the hub's own tokens (dev: 1,000; deploy default: 100 RUSD), started beside the pocket's own opening call in `/api/hub/tenant` and matched by the tenant's protocol key (`invoice_pubkey` from `lsp_ensure_tenant`), the token and the amount. If the hub's wallet cannot cover the contribution, the pocket still opens, send-only, and the server logs it; the worker alerts when the hub holds less than ten pockets' worth (`hub.token-funds`).

**Why this over the alternatives.** It works with Fiber v0.11 as released and keeps the contribution a setting, like ADR-23's CKB side. Patching Fiber to fund auto-accepted token channels would mean running a forked hub; a second channel opened by the hub toward each pocket needs the pocket to accept inbound openings, which hosted tenants refuse ("hosted tenants do not accept inbound channels").

**The pocket's side.** A RUSD pocket keeps, besides its tokens, the CKB its channel cell needs (181 CKB for a usual address, returned on close) and a 100 CKB fee reserve under a key derived from its root, so a force-closed channel can always be settled, also by the recovery kit (ADR-14). Both come back when the RUSD is taken out.

**Pocket files.** Each pocket build is published under content-addressed file names pinned in the bundle, so a new build never changes what an already-running server serves (overwriting the fixed names briefly broke the pinned servers on 6 Dec).

**Proven (dev chain, 6 and 7 Dec).** The hub's side of a new RUSD channel equals `HUB_POCKET_TOKEN_CONTRIBUTION`, and every block that takes payment except settle-up works in RUSD with the hub's balances checked (e2e/rusd.spec.ts, rusd-blocks.spec.ts, rusd-flows.spec.ts, rusd-api.spec.ts). **Not verified.** Testnet: RUSD funding is blocked by the Stable++ faucet (T-10), so the hub's testnet RUSD acceptance, the wallet's reserve transfer (CCC) and a testnet RUSD treat have never run. Recovering a RUSD pocket through the app, a settlement paid from the fee reserve on chain (unit-tested only), commissions and bookings in RUSD, and deadline refunds in RUSD have no spec. Openings the hub aborts are ADR-27.

## ADR-25 (6 Dec): how long a promised payment holds the payee's receiving room

**Finding.** The hub's view of a pocket's receiving room shrinks only when a payment arrives, so the server reserves room for payments it has promised (ADR-23). An independent audit found two gaps: an instant request stayed payable for an hour but held room for only its first 10 minutes, and a payment already sent but waiting at the hub for an away payee (`waiting`) held none. Either let two payments be promised the same room; the second then failed after the payer pressed Pay.

**Decision.** `reserveRoom` (lib/charge.ts) counts, per pocket and asset: instant requests that are `open`, until they expire (an hour by default, 10 minutes for app quotes); requests that are `waiting`, until they expire; and joins (hold invoices) that are `open`, for 10 minutes after they are made (`HOLD_ROOM_WINDOW_MS`). Held payments are already inside the hub's view.

**Why joins differ.** A join's hold invoice must stay payable until the order's deadline: Fiber releases a held payment when its hold invoice expires (fiber-lib v0.11.0-rc2 `channel.rs`: `hold_expire_at` = invoice timestamp + expiry, capped by the TLC expiry), so a short invoice expiry would refund every held join early. Counting an unpaid join until the deadline would let an abandoned join block the creator's room for days. The fan's pocket pays the moment the join is made, so after 10 minutes an unpaid join was abandoned. If it is paid later and no longer fits, the hub cannot deliver it and the fan's money stays in their pocket: nothing is taken, the join simply fails. (Settling a hold after its invoice expired is allowed once it is Received: fiber-lib `settle_invoice`, tested in `tests/invoice_settlement.rs`.)

**Proof.** e2e/not-enough.spec.ts: a promised request aged 30 minutes still blocks a payment that would not fit with it; so does one marked `waiting`; once it expires the same payment is accepted.
**Not verified.** The 10-minute window for an unpaid join assumes the fan pays at once; the committed specs do not pay a join after its window has passed.

## ADR-26 (6 Dec): a recovery is done when the channel's own settlement paid the destination

**Finding.** `/api/pocket/recover/done` counted a channel as recovered when the hub said its settlement was complete and the destination held at least the balance more than when recovery began. Any unrelated deposit to that address counted towards it.

**Decision.** The amount counted is what the channel's own settlement paid: outputs to the destination (plain CKB cells for a CKB channel, that token's amount for a token channel) of transactions that descend from the channel's commitment transaction, the hub's `shutdown_transaction_hash` once the force close confirmed (fiber-lib `channel.rs`, `update_close_transaction_confirmed`). The server walks each of the destination's latest 100 transactions back through its inputs, at most 12 steps (one settlement step per held payment, plus the balance), until it reaches that commitment transaction.

**Residual risk.** A destination with more than 100 newer transactions, or a settlement more than 12 steps from the commitment, is not found, so the channel stays "not done" and the pocket stays `closing`: a false negative that leaves the money where it is (already the user's), never a false positive. NOT VERIFIED: a case where the hub reports a settled channel whose settlement did not pay the destination; the walk is exercised end to end only by e2e/recovery.spec.ts (a CKB pocket); a RUSD pocket's recovery through this route is NOT VERIFIED.

## ADR-27 (7 Dec): the hub sometimes refuses its own funding input; reopen on the hub's failure record

**Finding.** On the dev hub (Fiber v0.11.0-rc2, hosted LSP) 45 of 1,577 pocket openings were aborted after the pocket had signed, with `Funding tx rejected: peer-added input #1 has the local funding source lock args`. The input named is the hub's own: the hub refuses to sign a funding transaction in which one of its own wallet cells is missing from its record of cells it funded itself. It is a race inside Fiber, not our code and not the dev funder key:

- Every hosted tenant shares the hub's `CkbChainActor` (fiber-bin `main.rs:436`, lsp `runtime.rs:204`), and with it one map `local_funded_inputs_by_tx` (ckb `actor.rs:42`). Here "local funding source" is the hub's node key lock (`actor.rs:113`), for the hub's channel and the tenant's alike.
- A pocket opening runs four steps through that actor. (1) The hub verifies the pocket's tx H1; with no tx of its own yet it records `H1 -> {}` (`actor.rs:307-311`). (2) The hub funds its side, H1 -> H2, and records `H2 -> {hub inputs}` (`actor.rs:173-205`). (3) The tenant verifies H2 against its H1 and moves whatever is recorded under H1 to H2 with a plain `insert` (`actor.rs:301-306`), overwriting the hub's set with `{}`. (4) The hub signs H2, finds its own input outside the (now empty) set and aborts (`signer.rs:111-120`, `network.rs:6651-6680`; the error is permanent, `error.rs:125`).
- Step 3 overwrites only if `H1 -> {}` still exists. The hub's `do_update_channel_funding` removes it with `RemoveFundingTx(prev_hash)` (`network.rs:6498-6524`), but it reads `prev_hash` from the store, and the hub's channel actor persists `funding_tx = H1` only at the end of its message handling (`channel.rs:5492`), after it has already asked the network actor to fund. When the network actor reads first, H1 is not removed and the opening fails. Measured from the hub log: from the channel's state change to `do_update_channel_funding`, the 45 failures took a median 109 µs, the 1,532 successes 451 µs.
- The pocket's half is not closed by the hub's `TxAbort`: a tenant that submitted its signed external funding ignores aborts (`channel.rs:1176`, `4256-4264`). It stays in its funding state until one of its inputs is spent by another transaction, then stops with `Funding input spent by another committed transaction`. All 45 channels behind those 225 log lines are exactly the 45 aborted openings: that error is this cleanup, nothing separate.

**What this means for people.** It is not a dev-chain artefact: a real wallet hits it at the same rate, for CKB and RUSD openings alike (the hub adds its own inputs to both). Nothing of the person's moves, since the transaction never gets the hub's signature. Before this decision the RUSD retry waited for the pocket's channel to read `Closed`, which never happens, so a person waited three minutes and was told "not confirmed yet"; and a second opening would have been refused as "already holds RUSD".

**Decision (tsunagu commit 98eeb28).** The hub's record is the signal. `waitForChannel` (apps/web lib/pocket-client.ts) asks `/api/pocket/opening/[channel]` whether the hub recorded the opening as failed, for the CKB and the token channel. `openTokenChannel` takes `replacingFailedOpening`: the pocket may replace its token opening only when it is that opening and it never became `ChannelReady` (packages/pocket runtime.ts, `isFailedOpening`; test in token-runtime.test.ts). Each opening is tried up to three times (`FUNDING_ATTEMPTS`), about 2 in 100,000 failing all three. The retried opening usually spends the same wallet cell (the hub's abort released it), which cleans up the stranded half.

**The proper fix is in Fiber.** In `CkbChainMessage::VerifyFundingTx`, merge instead of overwrite (`entry(new_hash).or_default().extend(moved)`), or leave the map alone when the verifier is an external-funding tenant. Both keep the check's purpose: only the hub's own funded inputs are ever in the map. To be reported upstream; we do not run a patched hub.

**Not verified.** No end-to-end run of the new retry (e2e is owned elsewhere; the spec to run is apps/web/e2e/rusd-desktop.spec.ts with the hub's race occurring, which cannot be forced). The race mechanism is shown from the source and the log timing, not reproduced in a Fiber test. A stranded tenant half whose cell is never spent stays in the tenant's channel list; whether it counts against the tenant's LSP quota is unchecked.

## ADR-28 (7 Dec): slow navigations show the loading screen as a layer, not as `loading.tsx`

**Decision.** The F_Loading screen is a client layer in the root layout (`app/_ui/NavigationLoading.tsx`). A click on an in-app link starts a 450 ms timer; only a navigation still waiting then shows the screen, which stays at least 300 ms and leaves when the new path renders (or after 20 s if the click never navigated). Its title names the destination ("Opening tsunagu/hana", "Opening your pocket").

**Why not `loading.tsx`.** A route's `loading.tsx` makes Next stream the page behind a Suspense fallback, and once the shell is sent the status is fixed: `notFound()` and `redirect()` inside the page would answer 200 instead of 404 or 307. Unknown handles, receipts, bills and orders are honest 404s today (e2e states, tip, invoice, shop specs). The layer keeps every status and never flashes on a fast load. **Not covered:** programmatic navigations (`router.push` after an action), which show their own step text instead.

## ADR-29 (7 Dec): the payment-failed screen states only what the hub read

**Decision.** F_Failed (`app/_ui/PaymentFailed.tsx`) replaces the inline alert in the treat, join, goal, question/commission/booking, unlock, shop and club flows, and only when the hub read the payment as failed, refunded or expired. Those states are final, so "nothing was taken", "X is still in your pocket" and "you're only charged once" are facts; the pocket's balance is read from the hub after the failure and left out if the read fails. Refusals before any payment (not enough money, a receiving limit, no rate) keep their own inline messages and actions.

**Retry.** "Try again" runs the same action. A request (question, commission, booking) is already saved when its hold fails, so the retry holds money for the same request rather than asking twice; the request page shows the same screen (`AskView.state` "failed"), and the creator no longer sees an unpaid request as one to answer. A fan whose join failed can join again, and the order page now shows their live place rather than the failed one (`myPlace`).

**Found while building it.** A request whose hold never started or failed kept one of the creator's open-request spots (`maxOpen`) until its deadline, days away, so five unpaid requests could close a creator's question block to everyone. Now a request counts while money is on its way or held for it, or for 15 minutes while its hold may still start (the same window bookings already used for a time slot).

## ADR-30 (7 Dec): closed orders say why, and published terms stay fixed

**Closed (F_Expired).** A group order or goal that no longer takes joins shows why and when, from its own record: it filled (confirmed time), it didn't fill (its deadline), or the creator closed it early (the reconciler's audit row for the move to closing). "Nothing was taken from you" appears only for people with no money in it; money still held in a closed order reads "on its way back", not "safe". The ways on are real: the creator's other open orders, her request block, her page.

**After publishing.** The creator lands on the share screen (V3Share: link, QR saved as a 1024 px PNG, the system share sheet, an embed card that now also serves group orders and goals). Edit changes only the words for joiners (`PATCH /api/campaigns/[id]`, audited). The name, price, target and closing time are what people joined on and what the oracle committed to, so they never change; the editor lists them as fixed and says to close and start a new one instead.

## ADR-31 (7 Dec): accepting money that waits, and warning before it goes back

**Decision.** `/money/waiting` (C_Accept) lists every payment waiting at the hub for the creator, each read from the hub first, with the hub's own `buffer_deadline` as the time it goes back (no time is shown when the hub gives none). "Accept all" is one passkey touch: it opens this device's pocket, which wakes on the hub and signs each payment in, and each outcome (landed, or already gone back) is read back from the server's hub read. The "waiting" push and the cards on Home and Money lead there. When a waiting payment goes back within 2 hours (or within the last quarter of its window, when the hub keeps payments less than 8 hours: the dev hub keeps them 1 hour, so it warns at 15 minutes), or held money that needs her (a request to answer, a full order to confirm) goes back within 24 hours, Home and Money show the going-back-soon alert (C_Expiring) with the action that keeps each.

**Found while building it.** A payment the hub gave up delivering (`lsp_get_payment_delivery` status `failed`, its buffer deadline passed) stayed `waiting` in our records for as long as the payer's pocket stayed away, so Home and Money kept offering to accept money that had already gone back (dev database: a treat from 6 Dec still "waiting" on 7 Dec, hub status `failed`). The state machine now reads the hub's failed delivery as `refunded` from `waiting` and `failed` from `open` (packages/core payment-request tests; packages/payments reconcile test with the hub's record kept as evidence), and the waiting list re-reads any payment the hub no longer holds.

**Why these windows.** The hub's buffer is days (testnet `max_buffer_duration_ms` is 7 days), so 2 hours is the last useful warning for a one-tap action; answering or confirming takes longer, so those warn a day ahead. **Not built:** a push for "going back soon" (the existing push fires once, when the payment arrives).

## ADR-32 (7 Dec): supporters, and what counts as support

**Decision.** `/home/supporters` (C_Supporters) lists everyone signed in who paid the creator for a treat, shop item, unlock, membership, group order, goal, request or chapter. Split shares, settle-up, invoices and app requests are not support. Each supporter's total is shown per asset (CKB and RUSD never added); ranking uses the CKB equivalent at each payment's stored rate. The level shown is the one the public wall shows (public notes only, `publicSupporters`), so the creator sees each person at the level everyone sees and private payments never raise a public level; people with no public note read "Not on wall". The board's "Message supporters" is not built: the product has no way to message supporters, so the button opens the thank-you wall instead.

## ADR-33 (7 Dec): what a receipt says anyone can check

**Decision.** A group order or goal receipt offers "Check it now": the reader's browser verifies the oracle's fill signature and commitment with the pockets' own code and finds this payment's hash among the paid ones (the order's public proof). Any other receipt claims only what is true: anyone with the link sees the same receipt, Tsunagu wrote it from the hub's record, and Fiber payments are not on a public ledger. Request holds stay private, so their receipts have no proof.

## ADR-34 (7 Dec): an order is settled by the money committed to it, and a group order takes no one past its target

**Finding (independent audit, 7 Dec).** The reconciler counted every participant whose payment failed as a hold that "could not be taken at settlement". A fan who joined again after a failed join, or whose join waited for an away creator and went back, therefore left a filled order "partial" for ever, and a question asked again after a failed hold never read "answered". Separately, the join route accepted joins while an order read "filled", so a group order could take more people than it needs, although the QA guide promises a refusal.

**Decision.**
- `payment_requests.held_at` is stamped in the same transaction as a payment's move to held or paid (backfilled from the reconciler's audit rows by migration 0028). Every status move goes through one function (`moveRequest` in packages/payments), the apps API's paid calls included (`servePaidCall`), so a payment that lands always gets its receipt and split shares, whoever saw it first.
- Settling counts only money that was committed: held, paid, or stamped `held_at`. A join that never got that far was never part of the order, whatever happens to it later.
- A group order refuses a join once it reads full (status filled, or held places reaching the target). Inside the join's transaction, under an advisory lock per order, it counts its places: money held, paid or waiting at the hub for an away creator, plus joins started in the last 10 minutes (`HOLD_ROOM_WINDOW_MS`, the window ADR-25 keeps receiving room for them). Two fans pressing Hold for the last place get one place between them; the other is told every place is taken and that one opens again if a payment doesn't go through. The order page tells a newcomer the order is full instead of offering to join.
- A goal keeps taking support while it reads "reached", until the creator confirms: going past a goal's amount is normal for a goal, and nothing in a goal is limited by places.

**Why not a snapshot at confirmation.** Marking the settlement set when the creator confirms would need the confirm route and the reconciler to agree on one moment, and a hold that arrives just after would be settled yet uncounted. A stamp written with the status move is atomic and holds whatever order things happen in.

**Proof.** packages/payments/test/reconcile.test.ts on a real PostgreSQL: a rejoin after a failed join completes (it read "partial" with the old count), a returned waiting join does not make a settled order partial, a hold that was held and then cancelled still does, and a question held again after a failed hold completes. e2e/group-order-edges.spec.ts runs two fans racing for the last place and a newcomer refused on a full order. **Not verified:** rows moved by an older build still running against the same database (the dev long run) are not stamped; settling also treats a request now held or paid as committed, so only a held-then-returned row moved by an old build is missed.

## ADR-35 (7 Dec): a lost phone's recovery is done when Fiber's settlement is over on chain

**Finding (independent audit, 7 Dec).** ADR-26's rule counted a recovered channel done once its free balance had arrived, or 24 hours after its last hold expired. The recovering page then stopped answering the watchtower, although later steps can still need its signature: (a) a pocket with nothing free was "done" as soon as the close confirmed, before its channel reserve (about 100 CKB) was claimed; (b) the grace could end before the balance and reserve settled, which Fiber does only after the holds, one signed step at a time; (c) a small hold that came back could satisfy the rule before the reserve arrived.

**Decision.** A channel is finished exactly when its settlement on chain is complete. Fiber v0.11.0-rc2 (fiber-lib `watchtower/actor.rs`): a force close's commitment transaction has one output under the commitment lock; each settlement step spends the current commitment cell and, while anything is still owed, leaves a successor whose lock keeps the same first 36 bytes of args as its first output (`has_successor_commitment_output`, the prefix search in `try_settle_commitment_tx`); the step that leaves none is the last. The server (`settlementOf` in @tsunagu/core, run through the gateway) follows the chain forward from the hub's `shutdown_transaction_hash`: it reads the indexer's history of that lock prefix, and for each step finds the transaction whose inputs spend the current cell, so a cell someone else made under the same lock is never mistaken for a step. `arrived` is summed from those transactions alone (plain CKB cells, or the token's amount), so an unrelated deposit never counts. A shutdown transaction with more than one output is a mutual close and settles at once. The device asks after every round and keeps signing until the server reads the settlement complete; the pocket's own "waiting for settlement" flag and the hold expiry are no longer consulted.

A finished channel that paid less than its free balance (the network paid it elsewhere) is recorded as `short`, logged, and the screen says how much arrived and that nothing more can come; it never says "your money is back" for it.

**A step that can't pay its fee.** Claiming a hold that came back after its expiry needs a second input, and a payout smaller than a cell needs topping up (packages/pocket rust `settle.rs`, `fund`). A pocket without enough in its fee reserve reports `needs_fee_input`. The recovery screen now shows that step, asks for 100 CKB (or what the reserve is short, rounded up to whole CKB, if more: `reserveTopUp`) from the person's own wallet into the old pocket's fee reserve (`feeReserveLock()`, the wallet's `payTo`), and keeps going; once every channel is finished, what is left in the reserve goes back to the same wallet (`returnReserve`).

**Proof.** packages/core/test/recovery.test.ts runs the walk against the real testnet recovery (commitment 0x46e9ae03…, first step 0x5635feb1… paying the hub and leaving a successor, last step 0x10e0e9a7… paying the owner 504.94998543 CKB): not complete after the first step, complete after the last, the hub's share counted only for the hub's address, a decoy under the same lock prefix ignored. packages/pocket/test/recovery.test.ts: the device keeps signing while the server reads the settlement incomplete, whatever reached the address, and reports a step that needs the fee reserve. e2e/recovery.spec.ts checks that no cell under the channel's commitment lock prefix is left when the screen says done. Read against the real dev-chain recoveries in the dev database (7 Dec, 12 channels): the 6 already marked closed read complete in 2 steps, each CKB channel paying its balance plus the 100 CKB reserve less the fee (400 → 499.99998543 CKB, 404.95 → 504.94998543 CKB) and each RUSD channel exactly its balance; the 6 still recovering (the held-money long run among them) read incomplete. **Not verified:** the fee-reserve top-up end to end (it needs a hold to expire after a lost phone; the dev long run that reaches that point, e2e/recovery-holds.spec.ts, runs an older build); a channel with more than about 50 pages of history under its lock prefix (it reads as not finished: a false negative, never a false positive).

ADR-26's walk backwards from the destination's latest 100 transactions is replaced by this forward walk.

**Where the walk starts.** The commitment transaction is the hub-reported `shutdown_transaction_hash` when the pocket's own view of the channel says Closed; otherwise the server asks the chain which committed transaction spent the channel's funding cell (`closingTransaction`, from the channel's `channel_outpoint`). Found in the rerun on 7 Dec: a recovered pocket's view stayed at ChannelReady after the hub force-closed (the hub's own view: Closed, UNCOOPERATIVE_LOCAL), so a recovery whose money was fully back never finished (commit a64dfeb).

## ADR-36 (7 Dec): pushes for money landing and money about to go back, in the person's own time zone

**Finding (independent audit, 7 Dec).** Quiet hours fell back to UTC: the browser's time zone was saved only when the person toggled a switch in Settings. There was no push at all when money landed (a treat, a shop order, a paid bill), although USER-JOURNEYS §7.3 lists "payment received"; and ADR-31 had left the "going back soon" push for waiting money unbuilt (LLD §7 `waiting.expiring`).

**Decision.**
- **Time zone.** Saved from the browser at sign-up; filled in at sign-in, or on Home, when none was ever saved (`rememberTimeZone`, never overwriting a saved zone there); shown on the quiet-hours row; Settings offers "Use this device's time zone" when the device's differs. A push names relative times ("in about 40 minutes"), never a clock time, so it never assumes a zone.
- **Sales and treats** (`sale.new`, a new group with its own switch, on by default): treats, shop orders (linking to Orders to send), unlocks, club months, paid bills (linking to the invoice), split shares and settle-ups. Chapters and app requests are bought in streams, one small payment at a time, so a push each would be noise; they stay on the Money screen.
- **Money going back** (`payment.expiring`, in the "Money waiting" group, so quiet hours never hold it): the reconciler records the hub's own buffer deadline (`lsp_get_payment_delivery.buffer_deadline`, never a guess) in `payment_requests.lock_expires_at` while it keeps a payment for an away payee; the push fires in the same window the screens warn in (`goesBackSoon`, now in @tsunagu/core and shared by both).
- **Deadlines** (`request.closing`, and `order.closing` extended): a held question, commission or booking still to deliver within a day, and a full order still to confirm within a day.
- **The invoice's client contact** is for the creator only, as the form promises ("only you see it"): it shows on her invoice list and invoice, and the view the public bill is built from leaves it out.

**Proof.** packages/notify/test/due.test.ts on a real PostgreSQL: the words and links per sale, chapters and app requests not pushed, both warning windows, requests and full orders due within a day, a muted group never sent, a sale held through quiet hours in Asia/Manila and sent at 07:30 there while money going back is sent at once. packages/payments/test/reconcile.test.ts: the hub's deadline is recorded. e2e/settings.spec.ts: a person signing up in Asia/Manila has that zone saved before opening Settings. e2e/invoice.spec.ts: the contact shows to the creator and not on the bill. **Not verified:** delivery of the new kinds to a real phone's push service (only the stand-in push service of e2e/notify.spec.ts, which covers the waiting push).

## ADR-37 (7 Dec): schema nothing uses is dropped; the drop waits for the long runs

**Decision.** `users.avatar_url`, `users.display_currency`, `users.locale`, the `devices` table and the `pocket_channels` table are removed (migration 0030; first written as 0029, renumbered when merged after 0029_block_titles_follow_name). None was ever read or written; both live databases hold nothing in them (checked 7 Dec: 0 rows, 0 non-default values). The viewer's currency stays a per-browser choice (ADR-9 amended): it also serves signed-out visitors, and an account copy would only matter for the few who use two devices. Push subscriptions have their own table; channels are read from the hub (ADR-3). `payment_requests.lock_expires_at` is kept and now used (ADR-36). The unused static copies of design boards are removed, `toNextLevel` (no design shows it) is removed, and `GET /api/blocks` (only tests called it) is removed.

**Applying it.** Migration 0028 (`held_at`, ADR-34) is additive and is applied to both databases. 0030 was held back while the long runs used the old columns, and applied to both databases on 7 Dec at 23:40 IST once a PC restart had stopped them (was: not yet applied to the dev database (`tsunagu`) or the testnet one (`tsunagu_testnet`): drizzle lists every column of a table in an insert, so the builds still running against them (the testnet app on :3100 and :3200, the held-money run on :3400, the audit app on :3500) would fail to create an account once those columns are gone. Apply it with `pnpm run migrate` in packages/db, against each database, once those runs stop. Until then the extra columns are harmless to the current code, which neither reads nor writes them.

## ADR-38: One definition of earnings (7 Dec, real-user audit)

**Decision.** What a creator earned is what reached her, less the split shares she paid on to collaborators (`earnedFrom` in packages/core). Money that went back counts what the payer put in. Home, Money and Stats all read only this. Before, split shares already paid out were counted as hers (73.35 CKB shown, 70.38 on the hub), and the three screens disagreed on refunds and on unlocks against chapters.

## ADR-39: Handles that are app routes are reserved, from the folders themselves

**Decision.** A handle equal to any top-level route or public folder (money, look, clubs, helper, settle, bill, asks, embed, overlay and the rest) cannot be claimed. The list is generated from `apps/web/app` and `apps/web/public` (`scripts/app-routes.mjs`), and a test fails if a new route is not reserved, so the list cannot drift. None of the 1,681 dev accounts held a newly reserved name.

## ADR-40: People see only sentences Tsunagu wrote

**Decision.** Errors shown to people are an allow-list of our own sentences (`PersonError`). Known passkey, pocket, hub and network failures are mapped to a plain sentence with a next step; anything else becomes a general one, and the raw detail goes to the console. The audit saw "balances do not match authorized TLC transitions" and a WebAuthn library message reach the screen.

## ADR-41: Display precision

**Decision.** Local money shows 2 decimals, and "< $0.01" for anything smaller. Balances show 2 decimals rounded down (4 below 1), so a balance is never overstated. Prices, receipts and exports stay exact.

## ADR-42: The free first chapter can be switched at any time

**Decision.** Turning it on publishes the first chapter's key; turning it off withdraws the key for new readers, and people who already opened it keep it. It is no longer ticked and locked without the creator choosing.

## ADR-43: A buyer confirms receipt only after the seller marks the order sent

**Decision.** "I got it" appears only once the order is marked sent, and the API refuses an earlier confirmation. The seller's list keeps Sent and Received apart.

## ADR-44: The payment's secret proves a purchase

**Decision.** A buyer holding the preimage of a paid unlock or chapter can open it before the server has read the hub's record; the record catches up in the background. The first open after buying used to wait on four server-to-hub calls (over 30 s under load); it now waits on none.

## ADR-45: A goal keeps taking support; only a group order is ever full

**Decision.** A group order takes no one past its target (ADR-34). A goal keeps taking support until the creator confirms it, as going past a goal's amount is normal. The screens follow the server: only a group order shows "Full" and offers no join. (The two audit fixes had taken opposite sides; the merge settled it this way.)

## ADR-46: Only payments not yet removed block take-out (QA area A, 8 Dec)

**Decision.** A payment in the hub's pending list blocks take-out and adding money only while it is not yet removed. Removed states such as `LocalRemoved` and `RemoveAckConfirmed` do not block; an unknown state still does. Before, a refunded hold kept take-out blocked for minutes, until another payment pushed the channel forward. Fiber itself waits for the last acknowledgements before closing. The alternative, waiting for the hub to clean up, can take hours.

## ADR-47: A pocket says when it goes away

**Decision.** The pocket and helper pages report themselves away when the page is hidden, closed or left (`/api/pocket/presence`), and their next hub call marks them present again. A sale then goes to the helper at once instead of to a phone that just closed. A pocket that dies without warning (a crash, a lost network) is still noticed after 25 s. A shorter window was rejected because an open pocket would flicker in and out.

## ADR-48: The minimum pocket is 200 CKB, defined once

**Decision.** Fiber sets 100 CKB aside, and the hub accepts only openings that bring at least 100 more. So the minimum is 200 CKB, defined once in core, and the app and the API refuse anything less before anything is signed. Before, a 150 CKB opening returned the hub's raw text after 63 s.

## ADR-49: Dates are written in UTC and shown in the viewer's zone

**Decision.** The server renders every date in UTC with a label, and the browser rewrites it in the viewer's own time zone (`LocalTime`). This removes the hydration error, and deadlines no longer show in the server's zone.

## ADR-50: A payment handed to a pocket that is not open is "waiting" (QA area C, 8 Dec)

**Decision.** Fiber v0.11.0-rc2's hub ignores its own return deadline once it has handed a payment to a creator's runtime, and will not put a runtime to sleep while a payment is waiting for it. Such a payment now shows as "waiting". The fan sees when it comes back (their own payment's expiry), and the creator can accept it when she opens her pocket. A pocket that goes away has its runtime put to sleep at once, so a sale made right after is held at the hub instead of being handed over. NOT VERIFIED: whether the hub fails such a payment back at expiry or force-closes the channel if the creator never returns.

## ADR-51: An unpaid checkout holds stock for 2 minutes

**Decision.** A failed checkout releases its unit at once. An unpaid one is released after 2 minutes, once the hub confirms nothing is on its way and the creator's invoice is cancelled. Until then the shop says the unit is "in someone's checkout" instead of "Sold out". Ten buyers racing for the last unit still get one winner.

## ADR-52: A payment the hub refused to start counts as failed, with the "nothing was taken" screen on every kind of block.

## ADR-53: Resuming a stopped membership charges nothing until renewal opens; the API refuses a charge while a paid month is still running.

## ADR-54: Free-chapter listeners are recorded with the key they opened (migration 0031), which is how ADR-42's promise is kept.

## ADR-55: Prices show two decimals with ≈; the charge stays exact (amends ADR-41).

## ADR-56: Only one tab may pay while another tab has the pocket screen open; the other tab is told why. A passkey prompt gives up after 90 s.

## ADR-57: A pocket approves only payments still arriving, each one on its own (QA area D, 8 Dec)

**Decision.** After a refund or a reload, a creator's pocket tried to re-approve every incoming payment, and the first refusal stopped the whole step. Confirming an order also treated fans' held payments as the creator's own sales. The fans' money stayed locked, and Confirm and Close early failed. The pocket now approves only payments still arriving, one at a time, and keeps held payments apart. An already-approved payment keeps its terms. Proven against a simulated signer that follows the real signer's rules; also run on the live hub through the area D browser tests.

## ADR-58: A join with no payment after 60 s is cancelled, after the hub confirms nothing was sent, whenever its order is viewed or someone else joins. The fan gets Try again.

## ADR-59: The person who asked reads a delivery only once it is paid, and a saved delivery can always be settled.

## ADR-60: Dates are written in British English in the viewer's zone (amends ADR-49).

## ADR-61: Counts and proofs use what was held when the order was confirmed.

## ADR-62: Every change goes through one save helper that never throws (QA area B, 8 Dec)

**Decision.** Twenty-one forms save through `lib/send.ts`. People see the server's own message, a "couldn't be reached" sentence, or a plain fallback, and what they typed stays. Before, a dropped connection made Save silently come back with no message.

## ADR-63: An editor saves with the version it opened, and a stale save is refused with the reason. Showing, hiding and page order are not part of the version. This stops a second tab from silently restoring an old title.

## ADR-64: The desktop builder asks before leaving unsaved changes, and its header says "Changes not saved yet" until they are saved.

## ADR-65: Removing a block asks first.

## ADR-66: Handles in links are case-insensitive and redirect (308) to the lowercase form.

## ADR-67: Embed frames have a fixed height for each kind of card (230 px for shop, 290 px for orders and goals), and titles are cut at two lines, never the button. There is no auto-height script, because many sites strip scripts.

## ADR-70: A settle-up debt can be paid in parts (QA area E, 8 Dec)

**Decision.** A debt bigger than the receiver can take in one payment used to be unpayable. The card now says how much the receiver can take now, fills that in, and says the rest stays owed. Each part is counted exactly, and the one-payment-at-a-time rule per payer still holds.

## ADR-71: A settle-up payment with nothing sent after 60 s is cancelled once the hub confirms it, as in ADR-58. Only the payer's own Pay button waits, and the card says why.

## ADR-72: Failed settle-up attempts are not listed on the tab; the payer is told at the moment it fails, with how much more is needed and a smaller amount offered.

## ADR-73: An expense can be changed or removed only by whoever added it, and only until a payment is made toward the tab after it.

## ADR-74: Apps are never charged for an empty answer. Access cannot be turned on with nothing to serve, and the quote says what a paid call returns.

## ADR-75: Splits on Access for apps are set on screen, as for every other block, not only through the API.

## ADR-76: App receipts show the amount and fee as caps, because the app's own node picks the routing fee.

## ADR-80: Held and waiting are defined once (QA area F, 8 Dec)

**Decision.** "Held for you" and "waiting" are defined once, in core. Money and the pocket both show what reaches the creator, with what fans put in beside it. Before, the pocket said "Waiting 9.9 CKB" while Money said "Held 10, Waiting 0".

## ADR-81: Days, weeks and months use the creator's saved time zone (UTC when none is saved), on Money, Stats, Supporters, the CSV and the daily push.

## ADR-82: A push the service fails (5xx, 429, network) is retried while still due: 1, 2, 4, 8, 16, then 30 minutes, at most 8 tries (migration 0032). A 404 or 410 removes the subscription.

## ADR-83: A push muted when it is due is dropped, never queued for when the kind is turned back on.

## ADR-84: An away payer's payments are read at most every 15 minutes, and the payer's runtime is put back to sleep afterwards. This stops the worker waking the same pockets every minute.

## ADR-85: Visits count on every public page of a creator, from one layout; embeds and overlays do not count.

## ADR-86: The public site has subpages (the founder, 8 Dec)

**Decision.** The landing page stays short and links to five pages, each answering one question with its own shareable link:
- How it works: the pocket, payments, money that waits, a lost phone.
- Ways to use it, with one page each for selling, group orders and goals, replies, tips and members, and settle-up.
- Fees.
- For developers: the HTTP 402 apps API, which had no public docs before.
- Help.

They share one header (a menu on phones), one footer and a closing call to claim a link. Fee, minimum pocket, hold limit and currency count are read from the code, so the copy can't drift from the product. The new routes are reserved as handles (ADR-39). the founder agreed on 8 Dec.

## ADR-90: Who counts as a supporter (Phase 10.3, 9 Dec)

**Decision.** A supporter is someone other than the creator who paid for tips, orders, goals, the shop, unlocks, chapters, clubs, questions or bills. Split shares, settle-ups and app calls are not supporters. CKB and RUSD payments by the same person count as one person. Days and months are cut in the creator's own time zone. A payment's time is when its money was first held, or else the row's last change. The existing "N people paid you this month" line now uses the same definition; before, it counted the creator's own payments and settle-ups.

## ADR-91: Test accounts are recognised and kept out of traction numbers

**Decision.** A test account is one of these:
- an account the test suites made (they send `x-tsunagu-suite`);
- one whose handle carries the suites' time stamp;
- one the operator marked (`users.test_account`, migration 0033).

Test accounts are left out of the operator numbers only; nothing changes for their owners. All 3,089 dev accounts that existed on 9 Dec are marked test.

## ADR-92: The operator page is private by an id allow-list

**Decision.** `/home/operator` shows paying fans, creators paid, week-on-week retention, volume per asset and how far sign-ups get. Only the user ids in `OPERATOR_USER_IDS` can see it, checked on the server; everyone else gets the ordinary 404, for the page and its API alike. Its weeks run in UTC, and a payment counts only when both people are real accounts. NOT VERIFIED: the funnel steps before a pocket exists, because they aren't recorded yet (Phase 10.2 adds them).

## ADR-93: Lightning requests use sha256 pool hashes (Phase 10.1, 9 Dec)

**Decision.** A Lightning request uses a sha256 hash from the pocket's pool, so the secret stays on the creator's device and a checkout works while she is away. The CCH order is treated as the payer.

## ADR-94: Lightning prices are shown in sats, with the bridge fee separate

**Decision.** A price is converted to sats at today's BTC rate, rounded up. The bridge (CCH) fee is shown separately and checked against a configured cap. Tsunagu adds no 1% fee on Lightning payments. The CCH's default 100-sat base fee is most of the price on a small treat, so the hub must set it lower; the config is the operator's.

## ADR-95: A Lightning request lasts one hour

**Decision.** A Lightning request lasts 1 h by default. It must exceed the CCH minimum by at least 60 s, and the invoice's final expiry delta is 8 h, under the ~11 h the trampoline budget allows (gate a).

## ADR-96: A pocket holds one channel per token

**Decision.** A pocket can hold a RUSD and a wBTC channel at once, one channel per token. A wBTC channel opens with 1,000 sats from the creator, and the hub adds `HUB_POCKET_WBTC_CONTRIBUTION`.

## ADR-97: Lightning unlocks open in the fan's browser

**Decision.** An unlock paid with Lightning opens in the fan's browser using the payment secret read from the CCH node. The server sees that secret only after payment.

## ADR-98: A fan with no account keeps their checkout by an access key

**Decision.** A Lightning payer has no account. The checkout's access key is sent in a header and lets only that fan reach their checkout and receipt.

## ADR-99: No new Lightning invoice for an away creator while one waits

**Decision.** While a Lightning payment waits for an away creator, no new Lightning checkout is made for her. Making any invoice wakes her runtime, and the hub would then hand the waiting payment to it, stranding the fan's money for hours instead of refunding it at expiry. Pocket-paid tips can wake her the same way; that is NOT changed yet.

## ADR-100: The guided start is three steps, kept on the server (Phase 10.2, 9 Dec)

**Decision.** The guided start (`/start/pocket`) is three steps: make a wallet, get CKB, open the pocket. Progress is kept on the server, so a person resumes where they left. An open pocket ends the guide, however it was opened. A wallet counts as ready at 265 CKB: 200 for the pocket plus 65 for its change. When the person has no CKB, "Pay with Lightning" is offered first.

## ADR-101: On testnet, the server asks the faucet for CKB

**Decision.** On testnet, the server asks the public faucet API for 10,000 CKB, at most once per account every 10 minutes. A failed ask doesn't use up the wait. Live test on 9 Dec: 10,000 CKB reached a JoyID-type address in under 2 minutes (tx `0x80d14261…bda8dd`).

## ADR-102: The mainnet "where to buy" list is checked, never invented

**Decision.** The mainnet list includes only exchanges CoinGecko showed trading CKB on 9 Dec: Binance, Crypto.com, HTX, Gate, KuCoin, Upbit and Indodax. Each is marked with the date it was checked, and the list is rechecked live.

## ADR-103: The onboarding funnel comes from recorded steps

**Decision.** The operator funnel comes from `onboarding_events` (migration 0034), which records each step reached, done or failed. "Opened a pocket" counts only pockets the guide saw open. NOT VERIFIED: the JoyID window (it refuses automated passkeys), and the full testnet and mainnet paths in the app.

## ADR-104: wBTC is off on testnet until gate (b)

Gate (b) is a run on the public testnet with testnet wrapped BTC and a testnet Lightning wallet (PLAN 10.1).

**Decision.** wBTC stays off in testnet browsers until gate (b) pins testnet cWBTC and proves a swap there. NOT VERIFIED:
- ~~Shop, unlock and bill paid with Lightning~~: covered since 10 Dec by `e2e/lightning-surfaces.spec.ts`.
- Testnet and mainnet.
- A creator away for longer than the test's 5-minute lifetime.
- Several swaps at once.
- A CCH node that requires a token.

## ADR-105: Keepsakes are opt-in Spores in the buyer's own wallet (Phase 10.4, 9 Dec)

**Decision.** "Keep it on chain" appears only on unlocks, club months and limited editions, never on tips; the API refuses tips. The receipt is stored as compact binary, not JSON, so a keepsake locks about 303 CKB (307 for a club month). That includes 1 CKB so a new holder can pass it on without CKB of their own. The exact figure, and that all of it comes back on melt, show before the wallet signs.

## ADR-106: One issuer key co-signs only paid receipts

**Decision.** A Tsunagu issuer key owns every creator's cluster. It co-signs a mint only after the server reads the payment as paid and checks that the transaction does nothing else. Mints spend a pool of reserved issuer cells, so they run side by side instead of conflicting. The key lives in a gitignored file named by `KEEPSAKE_ISSUER_KEY_FILE`, and the feature is hidden when no key is configured. On testnet, the issuer address needs funding.

## ADR-107: Access follows the holder

**Decision.** A holder opens an unlock or shows a club pass by signing a one-time challenge (nonce and expiry), checked against the indexer's live Spore lock. A kept unlock stores that purchase's payment secret, sealed with `TOKEN_KEY`, so a new holder can open the file. This weakens ADR-20 ("Tsunagu can't open the file") for kept unlocks only, and the screen says so before signing.

## ADR-108: Gifts and melts are signed in the holder's wallet

**Decision.** Gifts and melts are built and signed in the holder's own wallet. Tsunagu checks them and relays them, because the browser's chain link is read-only.

NOT VERIFIED:
- JoyID in a browser. A lock mismatch is refused, never admitted.
- Testnet, mainnet and explorer links.
- Limited-edition keepsakes end to end.
- A gift paid from the keepsake's own 1 CKB (unit test only).
- Many mints at once.

## ADR-109: Site illustrations are inline SVG from one character kit (Phase 10.5, 9 Dec)

**Decision.** Each public page has its own inline SVG scene, built from one kit of the board's characters, each with its own screen-reader description. The landing's motion piece is CSS only, with a pause button and a still frame that tells the whole story under reduced motion. Lightning and keepsakes are described as "coming to the public test network" until gate (b) and the testnet runs pass. NOT VERIFIED: Safari and Firefox rendering.

## ADR-110: Lightning buyers are reached through their own note (QA area I, 9 Dec)

**Decision.** A Lightning payer has no account, so a Lightning shop order must say how the seller can reach the buyer (email, Telegram or phone, at most 120 characters). It is kept with the order's note, which only the seller sees. For such an order, the seller marks it received. A Lightning unlock is kept in the fan's own browser, payment secret included (their Lightning wallet already holds the same secret, and it opens only this file), so it reopens after a reload. An open Lightning checkout is kept per tab, so reloading doesn't make a new invoice.

## ADR-111: Lightning limits that can't be gamed into lockouts

**Decision.**
- A take-out counts as under way only once the bridge holds the creator's wBTC (IncomingAccepted or OutgoingInFlight, read fresh). Quotes she only checks are limited to 10 per 10 minutes instead.
- A busy creator's refusal says when a checkout frees up.
- The per-creator cap (10 open invoices for the invoice's lifetime) is still a cost-free way for someone with several addresses to pause her Lightning sales for one lifetime. The lever is a shorter `LIGHTNING_TTL_S`, which needs the CCH's minimum invoice expiry set lower. NOT VERIFIED: abuse at scale.

## ADR-112: Lightning only where the bridge fee is at most a fifth of the payment (visual audit, 10 Dec)

**Finding.** A 5 CKB treat over Lightning cost the fan 115 sats, 100 of them the CCH's base fee. The product's promise is small fees.

**Decision.** Lightning is offered for a price only when the estimated CCH fee is at most a fifth of what the fan pays (`LIGHTNING_MAX_FEE_SHARE = 0.2` in `@tsunagu/core`). The estimate uses the node's own terms, `CCH_BASE_FEE_SATS` (default 100, Fiber's default) and `CCH_FEE_RATE_PPM` (default 3,000), set beside the existing fee caps. `smallestLightningPrice` finds the floor in CKB, RUSD or sats by searching `satsFor` at today's rates.
- The server refuses a smaller Lightning request with 400 and "Nothing was taken", before an invoice is made or the bridge is called.
- Treat: amounts under the floor disable Lightning with one line ("Lightning isn't offered under about N CKB here: the Bitcoin bridge's fee would be most of the payment."); `?pay=lightning` starts on the smallest jar amount that qualifies.
- Shop: the same, against the order total as it changes.
- Unlock and bill: a price under the floor doesn't offer Lightning and says why.
- The page carries the floor (`data-min`); specs read it from there, so they hold whatever fee the node runs with (the dev node now runs with a 2-sat base fee).

**Why a fifth.** At Fiber's default terms the floor is 404 sats (about 101 CKB at $0.004 and $100,000 a BTC), where the fan pays 505 and the fee is 101; a pocket payment costs 1%. Below that, Lightning costs the fan more than it gives the creator a new kind of buyer.

NOT VERIFIED: the floor on testnet and mainnet rates; an operator who sets the env terms lower than the node's real fee (the cap check still refuses the order, as before).

## ADR-113: A page's name and line come first; pictures stay the five mascots (visual audit, 10 Dec)

**Finding.** Sign-up never asked for a name or a line about the creator, so a new page's title was the raw handle; avatars are five mascots, no own photo.

**Decision.** Home's guide gains "Your name and picture" (to the profile editor) until a display name other than the handle, or a line about her, is set. Own-photo upload is not added: the mascots are drawn into the wall, the builder, Money's faces, receipts and overlays as inline SVG in the kit's style, and a public photo would need moderation the test network has no process for. Revisit with a moderation plan.

## ADR-114: One creator shell on desktop; block editors keep their own page (visual audit, 10 Dec)

**Decision.** From 900 px every signed-in screen of one's own (Home, Add, block editors, the goal, order and invoice forms, order detail, the pocket and its pages, Money, Stats, Settings, Supporters, Split, the helper, clubs, settle-up, asks, shop orders) renders inside one creator frame: a layout per route that keeps the sidebar mounted between screens. Content widths differ by kind (forms 680 px, dashboards 1,120 px, Money and the builder full width); the shell does not. Scene headers become full-width bands built from each board's pattern tile (`scripts/scene-tiles.mjs`) with the drawing at its own size.

**Block editors.** Handing an editor's page over to the builder at builder width was tried and dropped: it changed where saving lands and where a new block opens for every add-a-block flow (54 URL assertions in 28 specs, and real bookmarks). The editor keeps its own page in the shell and, from 1,100 px, shows the public page as fans see it beside the form. Fan sheets stay phone cards.

## ADR-115: The pocket shows the hub's last known balance before it is opened (visual audit, 10 Dec)

**Decision.** `/pocket`, `/pocket/add` and `/pocket/out` show what the pocket's channels last held, per asset (spendable as the pocket computes it: local balance less outgoing in flight; plus held), greyed and labelled "Last known balance". It is read from the hub with the person's own tenant token, the same `list_channels` call the pocket screen already made to tell an open pocket from a closed one; it never starts the pocket's runtime. Money that waits at the hub for an away creator is not in it; Home and Money show that as waiting.

The open pocket leads with the balance and Add money / Take money out; RUSD and Lightning are compact rows ("Hold dollars too", "Take Bitcoin payments") that open a sheet with their detail and wallet steps, and their panel sits in the pocket itself once it holds money (a balance is money she spends, not an upsell). Activity follows; clubs, settle-up, currency and notifications come after it.

NOT VERIFIED: the hub's figure against the browser's own read after a long time away with many TLCs still listed.

## ADR-116: A fan who signs up from a page goes back to it (visual audit, 10 Dec)

**Amended 11 Dec by ADR-170:** a fan now gets an account with no handle and no page; the return path below stands (ADR-171).

**Decision.** Every "get a pocket" link on a creator's treat, shop, club, question, unlock and bill screens passes `next`, so sign-up returns there after the look. Home for someone with no blocks who has paid a creator leads with that creator ("You're supporting X", back to their page, pocket and receipts, clubs); making a page is the guide's "Make your own page too". There is no separate fan account type: every account can have a page, and the difference is only what Home leads with.

## ADR-117: Lightning leaves the site's header until it is on the public test network (visual audit, 10 Dec)

**Decision.** The public site's header and phone menu don't list Lightning while its page says "Soon"; it stays in the footer, on Fees and on its own page. This follows ADR-109's "coming to the public test network"; it returns to the header when gate (b) passes.

## ADR-118: Pay links keep their full block id for now (visual audit, 10 Dec): superseded by ADR-119

**Finding.** Shop and order share links show a raw UUID (`…/shop?b=01a25db3-…`).

**Decision.** Not changed in this pass. A short link needs a per-creator slug column with a uniqueness rule, redirects for every link already shared, printed QR codes and embeds, and the routes resolving both; several specs and the bill and settle-up flows parse these links. Recorded as the next schema change for links; until then the share screens keep the full link, which never breaks.

## ADR-119: Shared links carry a short reference (visual audit #26, 10 Dec)

**Decision.** The links a creator shares (a shop item's pay link, a group order's or goal's link) carry a 7-character reference such as `/hana/shop?b=k7m2q9x`, not the 36-character id. Every page accepts the full id too, so no old link breaks. The reference is the start of a hash of the id, so nothing new is stored. It is resolved only among that creator's own blocks or orders, and grows if two of hers ever start alike. A reference that names nothing is answered with the ordinary not-found page. This replaces ADR-118's "keep the full id for now".

## ADR-120: Goals and group orders keep their own fan screens (visual audit #33)

**Decision.** A goal gathers an amount toward a target, so its screen leads with the amount bar and lets each supporter pick a share. A group order gathers people for a fixed price, so its screen leads with the faces of who joined and the one price. Making them one layout would hide the thing each one is about. They already share every part that means the same thing: the "What happens to your money" card, the pocket row and the hold button. The join sheet now shows the face thread as well.

## ADR-121: The hub's own liquidity is capped per account and per day (audit 06 M3, 11 Dec)

**Problem.** Accounts are free. Each pocket token channel the hub accepts gets HUB_POCKET_TOKEN_CONTRIBUTION (RUSD) or HUB_POCKET_WBTC_CONTRIBUTION of the hub's own tokens, so a crowd of throwaway accounts could tie up the hub's liquidity and leave real creators unable to receive.

**Decision.** Every contribution is recorded (`hub_contributions`). An account gets the hub's tokens at most twice per token in 30 days (its main pocket and its helper), and the hub funds at most `HUB_CONTRIBUTIONS_PER_DAY` token channels a day across everyone (40 unless set). Past a cap the opening is still accepted with nothing from the hub: the pocket can pay, and receives in that token once the cap frees; `token_contribution_capped` is logged. The local dev chain is not capped (its hub is a throwaway and the suites open hundreds of pockets).

**Rejected.** "Contribute only after the account's own funding confirms": Fiber's acceptor puts its funds in at `accept_channel`, before the funding transaction exists, so there is no later moment to add them without reopening the channel. "Only for accounts K days old": it would stop every new creator from receiving on their first day.

**Residual risk, stated.** The CKB side is the hub's own `auto_accept` (HUB_AUTO_ACCEPT_SHANNONS in its config), which Tsunagu's server never sees, so it is not capped by this; it is bounded by Fiber's per-peer channel limits and the operator's auto-accept amount. Reclaiming idle pockets (closing a channel that holds hub liquidity and has received nothing for a long time) is not built: closing a person's channel from the operator side moves money and needs its own design and dev-chain test. Both stay open in BUILD-STATUS.

## ADR-122: A charge is recorded before the hub is called, and each attempt names what it pays for (audit 05 P1-1, P1-3, P1-5, P2-3)

**Decision.**
- A payment request is recorded in the caller's transaction with its pooled hash claimed and no invoice (`invoice_address` is nullable), and the hub invoice is made after the commit (`issueInvoice`). A rollback leaves nothing at the hub, so a hash is never poisoned. Issuing is idempotent: an invoice on the hash that matches the request (amount, token or CKB, still open) is adopted; one that does not retires the hash, fails the request, frees its idempotency key, and the charge is retried on the next hash (up to three). No invoice is made for a request with under 30 seconds left. The payee's room is read from the hub before the transaction, so no lock or pooled connection waits on the hub. Joins and Lightning checkouts follow the same two phases.
- Bills, club months and split shares record what each attempt pays for (`payment_requests.subject`). When an attempt reaches `paid` it is applied to its subject in the transaction that moved it: a bill reads paid by it (even one voided meanwhile: the issuer has the money), a club month is added from the time it was paid (the receipt's time, which the keepsake replays), a share reads paid. A second attempt landing on a bill or share already paid is recorded and logged as `paid_twice`. A lapsed attempt is replaced only after the hub shows nothing of it is on its way (its invoice cancelled), never on the server's clock alone. Voiding cancels an open attempt at the hub first and voids under the row lock only when no attempt is live.

## ADR-123: Held payments are capped per creator at every join; group orders take 2 to 60 places (audit 05 P1-2, P2-16)

**Decision.** The cap of 60 held payments per creator (LLD §9; Fiber allows 125 TLCs in flight per channel) is checked inside each join's transaction, after the room lock that serialises every hold to that creator, for group orders, goals and requests alike; a join past it is refused with nothing taken. A goal does not turn extra shares into instant payments: that would break its all-or-nothing promise to the supporters who held. A group order's target is 2 to 60 in the rules, the draft check and the schema (the schema said 500 while the API refused above 60). LLD §9 should read "Group order: target 2–60" and "Ask: answer window 1–12 days" (the code's 12-day lock budget is right; the LLD's 13 was not).

## ADR-124: Attaching a pocket and saving its backup need a fresh passkey check (audit 06 M1, M2)

**Decision.** The passkey prompt a pocket screen already shows to unlock its backup key now answers a server challenge (`/api/me/step-up/options`, `/verify`). The signed answer, never the PRF output, earns a step-up grant: a random token, only its hash stored, tied to the session (signing out ends it), held in the page's memory only. Registering a main pocket or a helper needs a grant made in the last ten minutes, and the person gets a push when one is attached. Saving the recovery kit needs a grant; its lifetime is the session's, because an always-on helper saves kits for days with nobody at the screen. The kit's version must move forward by 1 to 64 per save, decided under a lock: forward only, so a stale kit never replaces a fresh one; bounded, so no save can refuse every later one. A stolen session cookie alone can no longer attach a pocket that takes the creator's sales or destroy the backup. Keeping the previous N kits was not built: with writes needing the passkey, overwriting is no longer an attack path. A helper "pending window" before it receives sales was not built for the same reason (the fresh passkey check is the owner's consent).

## ADR-125: A public deployment refuses to start without trusted proxy headers (audit 06 M5, L11)

**Decision.** On an https `RP_ORIGIN` without `TRUST_PROXY_HEADERS=true` the server stops at start with the reason, instead of only warning: every visitor would share one rate-limit bucket, and 31 junk sign-in requests a minute would lock everyone out. With the setting on, only the X-Forwarded-For entry our proxy added is read; X-Real-IP is no longer a fallback. Next.js does not expose the socket address, so per-IP limits without a proxy are not possible inside the app. deploy/README.md line 41 ("logs trust_proxy_headers_unset at start") should now say the server refuses to start.

## ADR-126: Uploads are streamed under a cap and a per-creator quota; replaced files are removed (audit 06 M4)

**Decision.** Unlock files, chapters and commission deliveries are refused on their declared length first, then streamed to disk under a hard cap, never buffered whole. A creator keeps at most `MEDIA_QUOTA_BYTES` (2 GiB unless set) of encrypted files. A replaced unlock file is deleted unless someone paid (or has a payment on its way) for the block since it was uploaded, since their key opens that file; a replaced unsent commission delivery is deleted. A file refused after it was written, or whose record failed, is deleted at once. A worker sweep of files with no record was not built: no path leaves one behind now except a crash between the write and the record.

## ADR-140: The hub writes its store synchronously (ops audit, 11 Dec)

**Decision.** `store_sync_writes: true` in `deploy/hub/config.testnet.yml`, as Fiber's own config asks of a node holding others' funds and as ARCHITECTURE and SECURITY already stated. fnn v0.11.0-rc2 started from that config logs `Store sync writes: true`. **Cost.** Slower writes. NOT VERIFIED: payment latency with it on.

## ADR-141: fnn never migrates its store unattended (ops audit, 11 Dec)

**Decision.** The hub container reads stdin from `/dev/null`, so a pending store migration exits with fnn's own message instead of waiting on its y/N prompt. An operator runs `docker compose run --rm -it hub migrate`, which copies the store aside first. Chosen over auto-answering "y" because a breaking migration may require closing channels first. NOT VERIFIED: a real fnn store migration.

## ADR-142: Hub checkpoints are pruned by a sidecar (ops audit, 11 Dec)

**Decision.** fnn writes a store checkpoint to `backups/` on almost every channel change and never deletes old ones (1,406 copies, about 64 GB, on the dev hub). A `hub-prune` service sharing the hub image and volume keeps the newest 20 (floor 2), outside the hub process, so a pruning bug cannot take the hub down.

## ADR-143: Backups are hourly sets on the host, copied off-box by host cron (ops audit, 11 Dec)

**Decision.** The `backup` service takes the database, media, the oracle state and the newest finished hub checkpoint every hour, as checksummed sets. A hub checkpoint is for disaster recovery through `fnn --restore` only, which marks risky channels Stale: close them, never resume them. Restoring keys is always safe; resuming an old store never is. A hub restore drill passed on 11 Dec, off the network (same node id, every tenant present). NOT VERIFIED: a database and media restore drill on a scratch machine.

## ADR-144: Readiness gates on the database, the hub and the chain; the worker only degrades it (ops audit, 11 Dec)

**Decision.** `/api/ready` returns 503 when the database, the hub (`node_info` with the operator token and the expected node id) or the chain (tip under 10 minutes old) fails, and 200 "degraded" for a stale worker heartbeat (503 with `?strict=1`). The heartbeat is a file on a shared volume, not a table. NOT VERIFIED: the container healthchecks running in Docker.

## ADR-145: Alerts are provider-neutral and off by default (ops audit, 11 Dec)

**Decision.** One `ALERT_WEBHOOK_URL` (Slack- and Discord-readable JSON) and an optional `SENTRY_DSN` through Sentry's envelope protocol without an SDK; once per event per 15 minutes per process; secret-looking values masked. NOT VERIFIED: delivery to a real Slack, Discord or Sentry project.

## ADR-146: Page views share hub work per group order (ops audit, 11 Dec)

**Decision.** One refresh in flight per order, a 5 s cooldown and a 3 s cap on how long a view waits, rather than dropping the refresh for anonymous viewers, which would leave a participant's own page stale until the worker's next minute. An order with money on the move is never served from the cached view (coordinator fix, 11 Dec).

## ADR-147: One CKB setting for the whole deploy (ops audit, 11 Dec)

**Decision.** `CKB_RPC_URL` also drives the hub (`HUB_CKB_RPC_URL` overrides it), so moving the app, the worker and the hub off the public node is one line.

## ADR-150: The operator sees each payment's secret once it completes; say so (audit 09 P1-4, 11 Dec)

**Finding.** "The app server never holds payment secrets", "Tsunagu cannot open the file" (ADR-20) and "only the payer can know the preimage" were false at settlement: the creator's pocket sends `settle_invoice` with the preimage through `/api/hub/tenant`, and the hub fulfils the upstream payment with it.

**What rc2 allows.** Nothing that keeps the secret from the operator. A hosted tenant's runtime lives inside the hub process (fiber-lib `lsp/`, docs/lsp.md), and settling a hosted invoice means giving that runtime the preimage so it can fulfil the hub's TLC, which in turn fulfils the payer's upstream TLC. Calling the hub's RPC directly from the browser instead of through Tsunagu's server would hide the secret from the server but not from the hub, which is the same operator, and it would expose the hub's RPC to the internet against docs/lsp.md. The secret is also known to every routing node, as in any Lightning-style payment.

**The unlock.** The content key is sealed to a pooled hash's secret before any buyer is known, so a fan can buy while the creator is away. Any scheme that lets a buyer open the file without the creator online, from the payment alone, lets whoever learns the payment's secret open it too. Wrapping the key to the buyer's own pocket key needs the creator's pocket (or her helper) online at the sale to do the wrapping; that is a sound later option for creators who run a helper, not built.

**Decision.** Keep the design; make every statement true. ARCHITECTURE §2 and §5.3, SECURITY §2 and §3.2, the Help answer, How it works, the developers page and the 402 route now say: the hub and Tsunagu's server learn each payment's secret when the payment completes; nobody can settle a hold or open a file before that; a paid answer's preimage is a bearer proof that the routing nodes, the hub included, also learn. The hold property still holds: nobody can settle early, because the secret is released only by the creator's pocket after the oracle's attestation.

## ADR-151: Pockets renew their own hub sign-in (audit 09 P1-6, 11 Dec)

**Finding.** Tenant tokens expire after `token_ttl_secs` (30 days) and nothing renewed them; the 5–6 Dec testnet pockets would stop paying, receiving and signing in early January.

**Decision.** `lsp_register_tenant` with a fresh RootSigner proof refreshes a known tenant and keeps its channels and keys (fiber-lib `lsp/service.rs` `refresh_authenticated`); the proof must be under five minutes old, so only the pocket can make it.
- The pocket renews when its token expires within 7 days, on every open and every 15 s of its serving loop (the always-on helper therefore never lapses), and once more whenever the hub refuses a call (`TenantTokenExpired`), then repeats that call. Renewal is single-flight.
- `POST /api/pocket/token` accepts a proof only from the root key the signed-in person's own pocket registered with, checks the hub answers for the same tenant, and stores the new token and expiry.
- `/api/hub/tenant` answers a refused token with HTTP 401 and `code: "token_expired"`; a Biscuit check that merely ran out of time is not mistaken for it (`isTokenRefusal`).
- The server cannot renew alone. It reminds: a push `pocket.signin` goes once per token to a pocket whose sign-in lapses within a week.
- Tests: `packages/pocket/test/closure-and-token.test.ts` (clock moved to 8, 6.99 and -1 days; a lapsed token renewed on use; two refused calls renew once), `packages/notify/test/due.test.ts`, gateway `isTokenRefusal`.

## ADR-152: A live pocket brings home the money of a channel the hub closed (audit 09 P1-1, 11 Dec)

**Finding.** After the hub force-closed a live pocket (T-4/T-5), the pocket's share needed the pocket's settlement signature; only lost-phone recovery gave it, and the screen said "Its money went back to your wallet".

**Decision.** The pocket's serving loop, every 15 s, and the closed pocket's screen answer the hub's watchtower for every channel the pocket has ever had (a channel history and a per-channel exit record are kept in its store), with the same signing recovery uses: `signWatchtower` to the exit script recorded at opening, the settlement contracts verified first (`configureChain` on the dev chain, `configureDeployed` from the pinned network profile otherwise). The screen reads each closure from the chain through the pocket's own chain source: *closing* (no closing transaction committed), *waiting* (the safety wait, with its estimated end), *returning* (the pocket signed), *returned* (the settlement is complete; the transactions that paid the person's address are linked). It never says the money is back before the chain does. A signing error is shown and retried.

**Limit.** Only an open pocket signs. A pocket nobody opens keeps its money waiting on chain, safe, until it is opened.

**Proof.** Unit: `packages/pocket/test/closure-and-token.test.ts`. Live, dev chain: `packages/pocket/test/live/force-close.live.test.ts` (real WASM, real hub, operator force close, arrival read from the chain). e2e: `apps/web/e2e/force-close.spec.ts` (written; runs once builds are allowed).

## ADR-153: The pocket cross-checks its chain reads with a node Tsunagu doesn't run (audit 09 P1-3, 11 Dec)

**Finding.** SECURITY.md said the pocket's checks used "a CKB source that is not the hub"; every read went through Tsunagu's own `/api/hub/ckb` proxy.

**Decision.** For the reads the signer's checks rest on (`get_live_cell`, `get_transaction`, `get_header`, `get_block_by_number`) the pocket asks Tsunagu's proxy and a public CKB node pinned in the bundle per network (`testnet.ckb.dev`, `mainnet.ckb.dev`, both answer browsers) at once. If they disagree the read fails closed (`ChainSourcesDisagree`); if the public node can't be reached, the proxy's answer is used alone, and SECURITY.md says that in that case the pocket trusts Tsunagu's proxy. Other reads (balances, indexer pages) are not doubled. The dev chain has no second source. Tests: `packages/pocket/test/chain-source.test.ts`.

**Also.** `store_sync_writes: true` in `deploy/hub/config.testnet.yml` (rc2 default is off; Fiber's sample says a node holding others' funds should turn it on). The running testnet hub predates it and was not restarted (NOT VERIFIED there). The "each pocket monitors its own channels independently" sentence was replaced by what is built (ADR-152, ADR-154).

## ADR-154: Commitment delay stays one epoch; the hub is the pocket's only watchtower (audit 09 P1-2b, P2-7, 11 Dec)

**Finding.** Fiber's watchtower answers a counterparty broadcasting an old state; for a hosted pocket that counterparty is the hub, which runs the only watchtower.

**Decision.** Stated plainly in ARCHITECTURE §2, SECURITY §3.2 and Help: Tsunagu cannot spend a user's money, but can pause a pocket (force close) and, while a pocket stays closed longer than the commitment delay, users rely on the hub's honesty. The delay stays at one epoch (about 4 hours): a longer delay only helps a pocket that can act on an old state within it, and rc2 gives a hosted pocket no revocation path of its own; it would lengthen every honest force close (T-4/T-5, lost phone) for nothing. Revisit when the SDK lets a tenant publish its own penalty, or with a watchtower independent of the hub. The pocket's revocation data stays on the device, which limits what a dishonest hub could gain.

## ADR-155: The pocket's network is a pinned profile; mainnet is a profile, not a fork (audit 09 P2-4, 11 Dec)

**Decision.** `packages/pocket/src/network.ts` pins, per network, Fiber's funding and commitment locks with the type-id cells that carry them, ckb_auth by out point and code hash, the sighash dep group, the invoice currency (`Fibd`, `Fibt`, `Fibb`), the epoch length, an independent CKB RPC and the explorer. Values are Fiber v0.11.0-rc2's `config/{testnet,mainnet}/config.yml`; each lock's code hash is checked against its type-id args in a test, and the ckb_auth hash was read from both chains (identical binary). The page's network now reaches the pocket as is: before, a `mainnet` page ran its pocket on testnet's scripts.

**Still needed for mainnet.** Fiber's final release (rc2's notes say not for mainnet); an upgrade and data-migration rehearsal of tenant stores from rc2 to final; the SDK fork rebased and reviewed (TECHNICAL §3); RUSD and wBTC pins for mainnet (`TESTNET_RUSD` has no mainnet twin); a mainnet hub config (`deploy/hub/config.mainnet.yml`) with its funding; mainnet CCH; legal review (SECURITY §5); the hub's operator token and Biscuit keys minted fresh; an independent review.

## ADR-156: The hub's CKB in each pocket fits what the pocket is for (audit 09 P2-5, 11 Dec)

**Finding.** `--fiber-auto-accept-channel-ckb-funding-amount 100000000000` put 1,000 CKB of the hub's against every 200 CKB pocket, fans included: 5:1, per sign-up.

**Decision.** The hub's auto-accept is off by default in `deploy/` (0). The app accepts each pocket's CKB opening itself (`lib/ckb-accept.ts`, enabled by `HUB_ACCEPTS_CKB_OPENINGS`), with `hubCkbContribution` (@tsunagu/core): a creator's pocket (anyone with a block) and a helper get twice their funding, at most `HUB_POCKET_CREATOR_MAX_CKB` (1,000); a fan's pocket gets at most its own funding, at most `HUB_POCKET_FAN_MAX_CKB` (200). Every side is 0 or at least 200 CKB (Fiber's 100 CKB reserve plus room). The worker sizes its funds alert from the creator maximum. The running dev and testnet hubs still auto-accept (not reconfigured); the app then finds nothing pending and does nothing.

**Coordination.** Per-account caps and rate limits on openings belong to `lib/token-accept.ts` and pocket registration (backend+security pass); they should gate `acceptCkbOpening` too. Reclaiming idle contributions needs the pocket's co-signature (a cooperative close); a force close would freeze users' money, so it is not done.

## ADR-157: The away-payee dispatch race, made visible and stated truly (audit 09 P2-1, P2-2, 11 Dec)

**What happens, from rc2's code and docs/lsp.md.** Any tenant call (Tsunagu's `new_invoice` for a sale) wakes an away payee's runtime. `lsp_evict_tenant` is refused while the tenant has unfinished deliveries (fiber-lib `lsp/service.rs`). A delivery dispatched to an awake runtime whose signer is offline goes InFlight, and the buffer deadline stops applying: it waits for the payee to open Tsunagu or for the payer's lock time, when the hub force-closes the away party (T-4/T-5) and ADR-152 brings the money home.

**Decision.**
- Every refused eviction is now logged (`evict_refused_payee_awake`, gateway `onEvictRefused`), so each case is visible instead of swallowed.
- The copy says the true bound: a fan's join or question to an away creator counts "once she opens Tsunagu, within a day at most (the network holds it for up to 24 hours)"; the tenant `new_invoice` cannot ask for a longer buffer (docs/lsp.md), so the 7-day `max_buffer_duration_ms` does not apply.
- How it works says a waiting payment lands if the payee opens before the time shown, and is released back to the payer after it.
- A deterministic fix needs Fiber: a tenant flag "do not dispatch until the signer subscribes". Offered upstream as a request; not in rc2.

## ADR-158: A payment has crossed Fiber's public testnet (audit 09 P2-3, 11 Dec)

**Decision.** Tsunagu's testnet hub keeps a public channel to Fiber's public node `bottle` (`0xe586d579…acb9f`, funding `0x9ebc4f62…b3f0`). With an outside node's direct channel to the hub switched off, three payments crossed bottle on 11 Dec: outside -> bottle -> hub (5 CKB), and twice outside -> bottle -> hub -> a pocket (10 CKB each; the pocket's own WASM signer settled them; the second pocket then took 209.99999472 CKB back out). Every id and hash is in research/public-network-proof.md; `packages/pocket/test/live/public-network.live.test.ts` repeats the pocket leg. **Not shown:** a payer or payee Tsunagu does not run (the outside node is ours), and a pocket paying out to a third-party invoice.

## ADR-159: Her pocket screens reuse the backup key for ten minutes; spending still asks (creator audit P2-13, 11 Dec)

**Finding.** Going from the open pocket to Take money out asked for the passkey again and re-opened the pocket (15 s), and every return to `/pocket` asked again.

**Decision.** `lib/pocket-client.ts` keeps the backup key unlocked on the pocket in the tab's memory (`rememberKitKey`, `recentKitKey`) for ten minutes. Only the pocket screen and Take money out reuse it, to read the pocket; closing the pocket asks the passkey itself, and every payment calls `unlockKitKey` as before. The key is the non-extractable AES key `kitKeyFromPrf` derives (it cannot be read out), is never stored, and is dropped when the tab is hidden or left (`pagehide`, `visibilitychange`) or the window passes.

**Rejected.** Reusing it for payments: each spend keeps its own passkey prompt as the person's consent.

## ADR-160: A block made from Add is nobody's until its first save (creator audit P2-11, 11 Dec)

**Decision.** `POST /api/blocks` writes the new row's config with `unsaved: true`. Each kind's `…ConfigToJson` keeps only known fields, so the editor's first save drops the mark. A draft still carrying it (and with no uploaded file) is left out of Home, the builder and reordering (`pageBlockIds`), and tapping the same kind again reuses it instead of adding a row (a question block takes the current pledge key). No migration: the mark lives in the existing JSON config.

## ADR-161: Waiting money is stated by its real window, and the helper by what it takes (creator audit P1-1, 11 Dec)

**Finding.** A treat paid while the creator was on Home waited 57 minutes and would have gone back. Fiber's LSP sets a deferred delivery's deadline to the earliest of the buffer cap, the invoice's own expiry and the incoming lock budget (fiber-lib `lsp/delivery.rs`, v0.11.0-rc2); instant charges are invoiced for an hour (`DEFAULT_CHARGE_TTL_MS`), so an hour is the bound, not the 24 h the LSP default would allow.

**Measured after the backend and Fiber merges (11 Dec, dev hub).** A sale wakes the away creator's hosted runtime (ADR-157), so the hub hands the payment over (`in_flight`) and the 1-hour buffer deadline stops applying: it then waits for the payer's own lock time. A treat to an away creator read "goes back in 1 day 18 h", a club month "2 days 18 h" (`lsp_get_payment_delivery`: `in_flight`, buffer deadline 1 h after sending, no longer the bound).

**Decision.** Home's waiting card names the first deadline; Home, the notifications page and the guide's pocket step say a treat, sale or club month waits a day or more and that Money shows the exact time (`lib/away-copy.ts`), and that it is then released back to the fan; the helper copy says what `receivingPocket` really routes to it: every instant sale, not only unlocks and chapters. The first version said "about an hour" from the invoice expiry alone; the retest on the merged build showed the in-flight path, and the copy follows what was measured.

**Already decided.** Memberships stay approved each month (ADR-8): Fiber has no pull payments; renewal reminders exist.

## ADR-170: Fans are not creators (fan audit F-2, 11 Dec)

**Decision.** A sign-up that starts from a creator's thing (`/start?next=<treat, shop, order, bill, tab…>`) is a fan sign-up: a name the creator sees and a passkey, no handle, no look, no public page (`users.handle` stays null). `/home` for an account without a handle is the fan home: creators supported, purchases, held money and payments on their way, pocket, clubs, settle-up, name, "Become a creator", sign out, with a fan bar (Home, Purchases, Pocket). "Become a creator" (`/start?creator=1`) lets the same account claim a handle (`POST /api/me/handle`, only when it has none; a unique index decides races) and pick a look. Accounts that already have a handle are unchanged. A fan's pocket shows "Ready to pay" and hides the Bitcoin receiving row unless it holds wBTC. This carries out the coordinator's decision of 11 Dec (ADR-227) and replaces ADR-116's "no separate fan account type".

## ADR-171: Every sign-up or pocket set-up returns to where it started, with what was typed (fan audit F-3, 11 Dec)

**Decision.** Sign-up links carry `next`, the group order's included. The pocket guide's done screen leads with "Back to <Mika's treat> to <send a treat>", named on the server from `next` (`lib/return-to.ts`). Pay sheets keep amount, note, quantity, delivery choice, address, question and goal share in the tab's sessionStorage (`useDraft`), cleared once paid. sessionStorage, not the URL, so an address or note never lands in history, logs or a Referer. A signed-in fan with no pocket sees "Set up my pocket to send 5 CKB" as the main action, and a pocket missing on this device at pay time shows the same link.

## ADR-172: Prices always carry a local figure (fan audit F-5, 11 Dec)

**Decision.** Every public-page price, treat amount, goal share and bill shows the viewer's money (browser region, or the pocket's choice) from the existing rates; under a cent reads "≈ under $0.01". Where the creator set her price in her own money, that leads ("₱350") with today's amount in the asset under it (`PriceTag`).

## ADR-173: Default tip presets (fan audit F-5, 11 Dec)

**Decision.** On mainnet a new tip jar is priced $1, $3, $5 and $10 (local pricing, charged in CKB at each payment's rate). On the dev chain and testnet the CKB presets stay, because a test pocket holds about 400 CKB and $1 at the real rate (about 667 CKB) already exceeds it; each amount still shows its real worth beside it. This deviates from "worth something sensible" on test networks, on purpose.

## ADR-174: A keepsake is offered only where its lock is in proportion to the price (fan audit F-6, 11 Dec)

**Decision.** "Keep it on chain" is offered and minted only when the CKB it locks is at most the price paid (`keepsakeProportionate`; RUSD and wBTC convert at today's rate; no rate, no offer). It is checked in `keepsakeView` and twice in `prepareMint`. The offer says it is optional, that the deposit comes from the fan's own CKB wallet, not the pocket, what melting means, and shows the deposit in local money.

## ADR-175: Add money tells the truth about money in (fan audit F-1, 11 Dec)

**Decision.** There is no card top-up, and the screen says so. It lists the real ways in for the network: the dev test wallet, the testnet faucet, mainnet exchanges (`CKB_EXCHANGES`), and Lightning for paying one creator without topping up. A blocked top-up lists each hold or waiting payment with the date it settles by.

## ADR-176: Anonymous treats (fan audit F-16, 11 Dec): withdrawn

Withdrawn in favour of ADR-195, which built private notes and nameless tips first (migration 0050). The treat sheet's "Only Mika sees my note" and "Send without my name" are ADR-195's fields, kept in the draft (ADR-171).

## ADR-177: Settle-up keeps the fee on top (fan audit F-12, 11 Dec)

**Decision.** The friend receives the whole debt; the payer adds the 1% routing fee. The button names the parts ("Pay Mika 6 CKB + 1% fee") and the exact total stays in the breakdown above it.

## ADR-180: The site leads with money that waits (site audit, 11 Dec)

**Decision.** The landing's H1 is "Nobody's charged until the order fills."; "One link. Every way to get paid." becomes the second line. Order: hero, money that waits, why not a bank transfer, every way to get paid, from a tap to a thank-you, who looks after the money, questions creators ask first, claim a link. The inert hero chips are gone; a real link goes to `#waits`. This carries out the coordinator's decision of 11 Dec (ADR-227) and replaces PRD §1's tagline order.

## ADR-181: One network line wherever someone could sign up (site audit, 11 Dec)

**Decision.** `SiteStatus` reads the deployment's network. Testnet: "Running on Fiber's public test network. Every amount here is test CKB, not real money." The dev chain names the local test network instead; mainnet shows nothing. It appears under both claim forms, in every subpage's closing band and in the footer.

## ADR-182: The words for how money is protected (site and Fiber audits, 11 Dec)

**Allowed.** "Nobody holds your money on the way"; "Tsunagu can't spend your money"; "the hub passes payments along and can close a pocket's channel"; "released back"; "shows in their pocket the next time they open Tsunagu".

**Removed everywhere** on the public pages, and asserted absent by `landing.spec` and `site-pages.spec`: "nobody in the middle", "in between", "can't freeze", "comes back by itself", "nothing to claim", "for nobody else" (unlocks), "only they can" (commissions), "only the payer can know the preimage".

## ADR-183: The comparison holds only facts that were checked (site audit, 11 Dec)

**Decision.** The landing's comparison has two columns, "while the order fills" and "if it doesn't fill", and no fee column, because PayPal and bank fees vary by country. Bank transfer and PayPal Friends and Family: the money is in the organizer's account. PayPal personal payments are excluded from Purchase Protection (PayPal's US buyer-protection terms). A Ko-fi goal pays out each payment whether or not the goal is reached (Ko-fi's help centre). Both sources are linked under the table with the date they were checked (11 Dec 2026).

## ADR-184: Sample prices are in pesos and per person (site audit, 11 Dec)

**Decision.** The hero sample shows "₱350 each, 23 of 30 joined"; treat and unlock rows show "from ₱20" and "₱50". The site never states a total that couldn't be published. **Known conflict:** at 11 Dec rates ₱350 is about 3,660 CKB, more than a testnet pocket's receive room, so no realistic peso-priced group order fits on testnet; ADR-185 states the limit where limits are discussed.

## ADR-185: The test network's receive limit is stated where limits are discussed (coordinator, 11 Dec)

**Decision.** Samples keep realistic per-person prices. Help ("Is there a limit on what I can receive?") and How it works say that on the test network a pocket can receive up to N CKB at a time, so a group order's total has to fit within that for now. N is read from `HUB_AUTO_ACCEPT_SHANNONS`; where it isn't set the line says "only a set amount" instead of guessing. Nothing is shown on mainnet.

## ADR-190: Group orders are the front door; creators refund a sale in full (features, 11 Dec)

**Decision.** The fee stays 1% (ADR-227). A creator refunds a tip, shop order, unlock, chapter, club month, bill or answered request in full from her pocket. The payer gets back everything they paid; her pocket also covers the return trip's 1% routing fee, so a refund costs her about 2% (Tsunagu's 1% on the sale is not returned, as with Ko-fi, Gumroad and Stripe). The landed refund marks the sale refunded (out of earnings, ADR-38), stops unsent split shares, ends a refunded club month and returns shop stock. Lightning-paid sales can't be returned from Tsunagu and say so. Offered for 180 days.

## ADR-191: Not used

The features pass skipped this number.

## ADR-192: Organizer tools (features, 11 Dec)

**Decision.** Up to 10 places per joiner, 2 to 12 choices and one question per order; places are counted in units. The join screen states what the hold covers and what it doesn't (delivery), and that only the organizer can release early. The organizer can release one held joiner while the order is open, mark each joiner's parcel sent, and the joiner confirms after it is sent. A public track record is computed from rows only. The CSV export defuses formulas.

## ADR-193: A share card on every live block (features, 11 Dec)

**Decision.** Every live block has a share card with its short reference link (ADR-119), a QR code and an embed.

## ADR-194: Payers hear about their own money (features, 11 Dec)

**Decision.** Seven notification kinds in a "yours" group tell payers what happened to their money (charged, released, refunded, sent, and so on). Every notification is also written to an activity list (`/activity`), and `/purchases` lists what a person paid for.

## ADR-195: Club posts and private tips (features, 11 Dec)

**Decision.** A club has members-only posts. Readers: the creator, members with a running month, and proven keepsake-pass holders (from 24 h after proof, posts up to the pass's month end). Post pictures are unlisted, not encrypted; files on posts came later (ADR-224). The creator sees a member list. A tip can carry a private note, can be sent without a name ("Someone" in public), and the creator can hide a note (ADR-213). Replaces ADR-176.

## ADR-196: Optional email, proven by a code (features, 11 Dec)

**Decision.** A person may add an email address, proven by a 6-digit code. Email is off and hidden unless `SMTP_URL` and `EMAIL_FROM` are set (or `EMAIL_TRANSPORT=dev`, which writes to the `email_outbox` table only and is ignored on an https origin, ADR-214). Tsunagu uses its own small SMTP client; STARTTLS is required unless the URL says `?tls=off`.

## ADR-197: Link previews and search basics (features, 11 Dec)

**Decision.** Generated preview pictures on the Node runtime, a per-request `metadataBase`, `robots`, `sitemap`, `favicon.ico`, an Apple icon and JSON-LD for a creator's page.

## ADR-200: The database pool has hard limits; the keepsake issuer locks a session, not a transaction (audit 05, P2-3)

**Decision.** Every pooled connection, in the web app and the worker alike, carries `statement_timeout` (30 s), `idle_in_transaction_session_timeout` (60 s) and a 10 s limit on waiting for a connection. The pool holds 10 connections. Each value is settable (`DB_POOL_MAX`, `DB_STATEMENT_TIMEOUT_MS`, `DB_IDLE_IN_TRANSACTION_MS`, `DB_CONNECT_TIMEOUT_MS`). None can be switched off: a zero or malformed value keeps the default. Waiting on a lock counts against the statement limit, so a stuck lock holder makes the next caller fail instead of queueing for ever.

The keepsake issuer's lock was `pg_advisory_xact_lock` inside a transaction. That transaction stayed open across chain sends and a dev-chain top-up that waits up to 60 s, so the new idle-in-transaction limit would have ended it. The lock is now a session-level advisory lock on a connection of its own (`withSessionLock`, packages/db), and no transaction stays open while the work waits on the chain. A cell reservation is still written before the lock is released, so two mints cannot be handed the same cell (the unique live-proxy index from 0041 backs that up). A new cluster's transaction is signed and its hash recorded as `pending` before it is sent. A crash or a lost answer after the send therefore leaves a row the chain settles, not an orphan cluster the issuer paid for. A caller that waits past the statement limit is told keepsakes are busy, with HTTP 503.

**Proof.** `packages/db/test/pool-settings.test.ts` and `session-lock.test.ts` run against the dev Postgres. They check that both timeouts are set on each connection, that a statement past its limit is cancelled (57014), that an idle transaction is ended and the pool carries on, that the wait for a connection gives up, that two pools' holders serialise, that work longer than the idle-in-transaction limit survives, that the lock is released when the work throws, and that a waiter gives up at the statement limit.

**NOT VERIFIED.** The keepsake mint on the dev chain after this change. It needs a build and a browser, which were not allowed during this pass.

## ADR-201: Notifications keep a watermark (audit 05, P2-13)

**Decision.** `worker_state` (migration 0070) keeps, under `notify.send`, the moment the last notify run that finished started reading. A run looks back the usual 9 hours, or to that watermark less 5 minutes when the worker was down for longer, but never more than 14 days. A fresh deployment (no watermark) never replays history. `notification_log`'s once-key still claims every notification once, so looking further back never sends twice. A run that fails part-way leaves the watermark where it was. The watermark only moves forward (`greatest`).

**Proof.** `packages/notify/test/watermark.test.ts`. A treat that landed 30 hours ago, during a two-day outage, is sent once, and a repeat run and the next run send nothing. A run that fails on a write leaves the watermark alone. The window rules are unit-tested.

## ADR-202: Held money in a closed order waits for the creator's pocket; nothing releases it sooner (audit 05, P2-9)

**What fnn v0.11.0-rc2 allows (source read).** `cancel_invoice` (fiber-lib `fiber/network.rs` `cancel_invoice`) marks the invoice `Cancelled` and queues `SettleHoldTlcSet`. Failing a held TLC is a commitment update, and for a hosted tenant every commitment signature comes from the external signer: `sign_v2` returns `AwaitingExternalSignature` and the channel parks (`checkpoint_external_wait`, fiber-lib `fiber/channel.rs`). So with the creator's device offline, the hold stays committed until her pocket signs, or until the TLC's expiry. Nothing on the hub's side can release it sooner.

**Why the server does not cancel on her behalf.** A tenant call (`cancel_invoice` with her token) wakes her hosted runtime. `lsp_evict_tenant` then refuses while the runtime has any TLC (`HostedTenantActivity::is_idle` counts every TLC in every channel, `lsp/runtime.rs` `ensure_idle`). A creator with held payments would stay awake, and every later sale to her would be dispatched to a runtime with no signer, which is ADR-157's stranding, for days. The fan gains nothing from it: the money still cannot move until she signs.

**Measured read-only on the dev hub (11 Dec).** Orders `01a25493…` and `01a2535a…` have been `closing` since 8 Dec. Their creators' runtimes are `cold`, and the hub's own channel view (`list_channels {pubkey}`, an operator read) shows the holds `Outbound: Committed`, expiring 12 Dec 11:34 and 19:34 UTC. That is about four days after the deadline.

**Decision.**
- A new worker job, `hold.return-times`, reads that expiry from the hub's side of the creator's channel. This is an operator read that wakes nobody. It records the expiry as the hold's `lock_expires_at`.
- `order.release` tells an away creator once a day that people's money waits for her pocket to give it back, and the latest date it goes back by itself.
- `order.returning` tells each fan once that their money goes back as soon as the creator opens Tsunagu, or by itself by that date at the latest, and that nobody can take it.
- `heldForFan` carries `closed` and `returnsBy` for the fan screens.
- The "closes in N h" push no longer says the money "goes back by itself" as if it were immediate.

**For the fan-ux agent.** The held-money screens should show `returnsBy` (lib/campaigns.ts `heldForFan`) and say "back when <creator> opens Tsunagu, or by <date> at the latest". Any copy that says held money "goes back by itself" at the deadline is not true.

**Hazard found, not fixed (needs Fiber).** The same `is_idle` rule means any sale to an away creator who holds TLCs (an open group order, a question waiting) wakes a runtime that can then not be put back to sleep until those TLCs resolve. ADR-157's upstream request, "do not dispatch until the signer subscribes", is the fix. Until then the hold copy and this ADR state the bound truthfully.

**Amended 11 Dec (docs pass).** After the latest date the hold is released, but the payer's own pocket still takes it in when it next opens (T-4), so no screen or notice says it comes back "by itself": they say "when its hold ends, by <date> at the latest" and that the pocket takes it in (ADR-182).

## ADR-203: The worker sweeps what only a person's page used to move (audit 05, P2-12)

**Decision.** Four sweeps are added to `apps/worker/src/sweeps.ts` and `packages/notify/src/creator.ts`:
- **keepsake.sweep** (every 5 min). A keepsake left `minting` follows its hash on the chain: committed becomes `live`, rejected becomes `failed`. A mint the chain never saw, or one recorded before hashes were kept, is failed after 30 minutes only while its reserved proxy cell is still unspent. In that case nothing was minted and the buyer can keep it again. If the cell was spent, the mint may have landed under a hash Tsunagu doesn't have, so the row is left as it is and logged (`keepsake_minting_unresolved`) for a person to settle, never guessed. Pending creator clusters are settled the same way.
- **lightning.sweep** (every 2 min, only when `CCH_RPC_URL` is set). Unwatched Lightning checkouts (up to 2 days) and take-outs (up to 1 day) follow the bridge's order status. The first time the bridge holds a fan's payment, that moment is recorded.
- **liquidity.check** (every 10 min, LLD §7). For each open group order or goal, it compares what the order still needs (net of the fee) with the hub's side of the creator's ready channel in the order's asset, read from the hub's own records. When the room is short, `order.room_short` tells her once a day to take some money out.
- **pocket.pool_low** (in the notify run). An away creator (unseen for 30 min, no connected helper) who has something on sale through her own payment slots, with fewer than 10 of the 40 left, is told once a day to open Tsunagu.

**Proof.** `apps/worker/test/sweeps.test.ts`: every mint case (committed, rejected, in the mempool, never seen with the proxy unspent, legacy with the proxy unspent, legacy with the proxy spent, too recent), a run repeated, a cluster, a Lightning order and take-out, the room check, and the return times. `packages/notify/test/creator.test.ts` covers the pool-low and release dues. These tests were written alongside the code, not before it.

## ADR-204: Club renewals are reminded and their end is told; no renewal request is made in advance (LLD §7 `membership.renewal`)

**Decision.** The LLD asked for a renewal request to be created 3 days ahead. This is dropped. An instant invoice is payable for an hour (`DEFAULT_CHARGE_TTL_MS`) and claims one of the creator's pooled hashes, so a request made days ahead would expire unused and hold a slot meanwhile. Fiber has no pull payments (ADR-8), so the member approves each month. What exists: `membership.renew` (the renewal window is open), `membership.ended` (the month ended unrenewed), and the month applied from the moment it was paid (moveRequest's subject path, master; audit 05 P2-7 and finding 9, verified in `packages/payments/test/attempts.test.ts`). Token refresh is the pocket's own (ADR-151) and is not duplicated.

## ADR-205: Presence on the database clock; fees as paid; settle-up clears what was asked; a per-payer rate (audit 05, P3-3, P3-4, P3-5, P3-7)

- **Presence (P3-7).** `last_seen_at` is written with the database's `now()`. Each process keeps its measured offset from the database clock, refreshed once a minute, and `isConnected` judges the 25 s window on it. The dev database's container clock was measured 2.4 s off the host's. Proof: `packages/payments/test/clock.test.ts`.
- **Fees (P3-4).** When a payment lands, the fee in the payer's own `get_payment` record (`fee`, a u128 sent as hex) replaces the estimate on the request and its receipt. With no fee there, the estimate stays. Proof: `reconcile.test.ts`, failing first.
- **Settle-up (P3-5).** A settlement clears the part of the debt it was asked for (`settledAmount`). Rounding the fee up can give the receiver a shannon more, and recording that left a one-shannon debt the other way that nobody could pay. Proof: `settle-up.test.ts`, failing first, at 1%, 2.5%, 3.33% and 9.99%.
- **Rate (P3-3).** One signed-in payer may start at most 30 payments a minute, finished or not, checked with the open cap in one indexed read. The answer is 429 (`ChargeRateError` is a `ChargeLimitError`). The in-process limits in `proxy.ts` are the security pass's file and were not touched. Proof: `attempts.test.ts`, failing first.
- **Statement target (P3-6).** `statementTarget` refuses an order target a JSON number cannot hold exactly. The largest goal, 10^14, fits. The proof route no longer builds a statement with a missing target read as 0.

## ADR-206: Indexes on large tables are built concurrently before their migration (audit 05, P3-10)

**Decision.** Drizzle runs each migration in a transaction, where `CREATE INDEX CONCURRENTLY` is refused. A new index migration writes `CREATE [UNIQUE] INDEX IF NOT EXISTS`. On a database large enough for an index build to block writes noticeably, the operator first runs `DATABASE_URL=… pnpm -C packages/db index:concurrently migrations/<file>.sql`. That builds each declared index with `CONCURRENTLY IF NOT EXISTS`, outside any transaction and with no statement limit, and the migration then finds it built. 0072 follows this. Proof: `packages/db/test/concurrent-indexes.test.ts`.

## ADR-207: `packages/pocket/src/runtime.ts` stays over 800 lines for now (audit 05, P3-1)

**Decision.** The runtime's types moved to `runtime-types.ts` (1,442 lines down to 1,254, with every name re-exported). The `Pocket` class itself is one stateful object: a single queue serialises every WASM call, and its private maps (preimages, hold secrets, channel records) are shared by every method. Splitting it means moving that state behind an interface, and that change must be proven with the live pocket suite on the dev chain (`packages/pocket/test/live`), which this pass was not allowed to run. Recorded as a deliberate exception until that suite can run. `schema.ts` (803 lines down to 709, with the keepsake tables moved to `schema-keepsakes.ts`) and `keepsakes.ts` (758) are under the ceiling.

## ADR-208: Columns nobody read are dropped or used (completeness audit F-16)

**Decision.**
- `messages.shown_at` and `blocks.price_minor` are dropped (0071). `campaigns.unit_price_minor` is the price every reader uses.
- `push_subscriptions.last_success_at` is now read: a device that fails again after taking no push for 30 days is retired at once, while one blip on a quiet device only counts.
- `audit_log` stays an internal record, as the audit allowed.
- `blocks.currency` is read in many places, so the audit's count of five dead columns was four.

**Deploy order.** The old web and worker select the dropped columns, and the new worker needs `worker_state` (0070). Stop the old processes, run `pnpm -C packages/db migrate` (0070 to 0072), then start the new build. These migrations were not applied to the shared dev database: its running build is master's and would break on 0071. Every DB test here ran on throwaway databases.

## ADR-209: One reconcile applies every move an order's facts allow (found by the between-states e2e)

**Decision.** `reconcileCampaign` steps the order's state machine until it stops moving (at most 4 steps), recomputing the facts for each state it passes through, and records the result as one move from the first state to the last. Before this, an order closed with nobody in it went from open to closing in the close call and reached refunded only on a later reconcile. The page reloaded after closing skipped that reconcile, because one had just run (the 15 s reuse), so it stayed on "Refunding" until the next view after the cooldown. No transition is newly allowed: only the ones the facts already allowed happen together. Proof: `packages/payments/test/reconcile.test.ts`, which failed first.

## ADR-210: Sessions slide to 14 idle days within 30, under a __Host- cookie; step-up grants count only in their session (audit 06 L10, follow-up N8, 11 Dec)

**Finding.** Sessions lasted a fixed 30 days whatever their use, the cookie had no prefix, and a step-up grant was checked against the person only, so a grant taken from one session counted in another.

**Decision.**
- A session ends 14 days after its last use and never more than 30 days after it began (`SESSION_IDLE_MS`, `SESSION_TTL_MS`, `slidSessionEnd`). Use moves the idle end forward at most once a day (one write). The cookie's own life is the 30-day cap; the server ends an idle session sooner.
- On https the cookie is `__Host-tsunagu_session` (Secure, Path=/, no Domain, so no subdomain or plain page can set or shadow it). The old name is still read, so the change signs nobody out; a sign-in writes the new name and deletes the old one. A local http server keeps the plain name.
- A step-up grant counts only with the session token it was made in, and only while that session is live (`stepUpIssuedAt` joins the session). It lasts to its session's absolute end, so an always-on helper keeps saving kits as before, and stops with that session.

**Rejected.** Shorter absolute sessions: the always-on helper would have to be signed in again more often than today, for no protection the idle end doesn't already give. Rewriting the cookie on every slide: server components can't set cookies, and the server-side end is what decides.

**Proof.** packages/auth tests: idle and absolute ends, a slide capped at the absolute end, an idle session refused, a grant refused in another session of the same person and after its session lapsed.

## ADR-211: The encrypted-file uploads skip the proxy and stream; quotas are checked one creator at a time (audit 06 follow-up, N1 to N3, 11 Dec)

**Finding.** Next.js copies every proxied request body in memory for replay and stops at `proxyClientMaxBodySize` (10 MB, next 16.5 `body-streams.js`), with a console warning and no error. Unlock files, chapters and commission deliveries above 10 MB were stored cut short and sold broken, and `storeUpload` never compared the stored length with the declared one. Separately, the quota was checked before writing with nothing held, so parallel uploads could each pass it, and page pictures were read whole whatever their length.

**Decision.**
- The matcher in `proxy.ts` leaves out exactly `/api/unlocks/[id]/asset`, `/api/metered/[id]/chapters` and `/api/asks/[id]/delivery`; those routes run the same origin check themselves (`isCrossSiteMutation` in @tsunagu/core, `lib/upload-guard.ts`). `test/proxy-matcher.test.ts` compiles the matcher as Next does and checks the money routes beside them still pass through.
- A stored upload must end at exactly its declared length (`streamToFile`); longer or shorter is refused and nothing is left on disk.
- The quota check and reservation run one creator at a time in the process, counting uploads accepted but not yet recorded, with at most two of hers in flight.
- Page pictures are read under their 1.5 MB cap (`readCapped`), chunked bodies included.

**Rejected.** Raising `proxyClientMaxBodySize` to 100 MB: the proxy would then hold up to 100 MB per upload in memory.

## ADR-212: Starting a recovery needs the passkey and revokes the lost pocket's tokens first (audit 06 L6, 11 Dec)

**What rc2 allows.** Revocation is by epoch only: `lsp_revoke_tenant_tokens` advances the tenant's epoch, and every token carries the epoch it was issued in (fiber-lib `lsp/registry.rs` `revoke_tenant_tokens`, `lsp/token.rs`). There is no per-token revocation, and a registration after the revocation gets a token of the new epoch.

**Decision.** On the first call of a lost-phone recovery the server revokes the tenant's tokens, then registers the backup's proof, so the lost device's token stops working and the recovering page's new one lives. Because the revocation precedes the proof's check at the hub, starting a recovery now also needs a fresh step-up grant: the passkey prompt that opens the backup earns it (`lib/recovery-client.ts` sends it). A hub that can't revoke is logged and the recovery goes on. Renewals (`/api/pocket/token`) do not revoke: two tabs of one pocket would revoke each other's new tokens in turn.

**Not built.** Revoking when a helper is removed (there is no remove-helper action) and an operator action to revoke one tenant from the operator page.

## ADR-213: A fan's private note stays private; members-only pictures stay members-only (audit 06 follow-up, N4, N5, 11 Dec)

**Finding.** `DELETE /api/messages/[id]/hide` ("show it again") set `messages.public = true`, the column that also holds the fan's choice to send a note privately, so a creator could publish a private note on her wall, overlay and receipts. Pictures in members-only club posts were served to anyone with the link and cached publicly for a year.

**Decision.** Hiding is the creator's own mark (`messages.hidden_at`, migration 0080); every public view requires `public` and no `hidden_at`; showing a private note is refused. Notes hidden before this stay off the wall, since a hidden note and a private one could not be told apart. A picture used in club posts and in none of the creator's blocks is served only to someone who may read that club's posts, with `private, no-store` (migration 0081 indexes `club_posts.image_id`); a picture she also shows publicly stays public.

## ADR-214: Email codes: tries counted atomically, three per address an hour, never kept in a real send's outbox (audit 06 follow-up, N6, 11 Dec)

**Decision.** A code try increments the count in the same statement that refuses past five, before the code is compared, so parallel tries can't each read the old count. One address gets at most three codes an hour from any number of accounts. A real (SMTP) send's outbox row records "[code withheld]" in place of the code; the dev outbox keeps it, which is its purpose, and is ignored on an https origin (real mail set up beside it still goes out).

## ADR-215: Bounds on chain reads and on new keepsake clusters (audit 06 L5, L7, 11 Dec)

**Decision.** Indexer pages (`get_cells`, `get_transactions`) are capped at 1,000 rows (pockets ask 100 at most, CCC 10 by default). Chain reads through `/api/hub/ckb`, `/api/ckb-rpc` (a batch counts its size) and the sweep's input checks are capped at 1,200 a minute per person. The hub's list of every channel is read once per 5 s for channel lookups. Off the dev chain the issuer makes at most `KEEPSAKE_CLUSTERS_PER_DAY` (20) new creator clusters a day, counted under the issuer lock; past it the buyer is told to try the next day.

## ADR-216: A backup whose version ran ahead is saved as the next one (audit 06 follow-up, N12, 11 Dec)

**Finding.** The pocket moves its kit counter before each save, so failed saves (a missing grant, a dropped connection) leave gaps. Once the gap passed 64, `kitVersionRefusal` refused every later save, and since nothing is signed without a saved backup, the pocket could sign nothing again.

**Decision.** The kit route answers that refusal with the version it holds; the pocket saves the same kit as that version plus one, once. Any other refusal still stops the save. The bound of 64 stays: with saves needing the passkey it is no longer an attack path, but it still stops a single save from moving the version arbitrarily far.

## ADR-217: The server relays only fee-reserve sweeps; contributions are reserved outside hub calls (audit 06 L4, follow-up N11, 11 Dec)

**The real answer on the node's checker.** CKB 0.210's `send_transaction` defaults to the `passthrough` outputs validator (`rpc/src/module/pool.rs`); `well_known_scripts_only` accepts only secp256k1 sighash/multisig and configured locks, so it would refuse a JoyID destination, which is how many people receive. The validator was never the protection; what the server agrees to relay is.

**Decision.** `/api/hub/send-transaction` reads each input from the chain and relays only the pocket's own sweep, as the pocket's Rust builds it: 1 to 64 plain cells (no type, no data) under one secp256k1-blake160 lock, one dep, no header deps, one plain output elsewhere (`reserveSweepRefusal` in @tsunagu/core). The hub's contribution to an opening is decided and recorded in its own short transaction and corrected after the hub answers, so the lock all contributions share is never held across hub calls.

**Residual.** The day's contribution budget (40) is shared by everyone, so a crowd of throwaway accounts with funded pockets can use it up and leave that day's new pockets unable to receive until the next day. Weighting it by account history would stop a real creator receiving on her first day; this is accepted and watched (`token_contribution_capped`, `ckb_contribution_capped` in the logs).

## ADR-220: Shop items can have choices (extras, 11 Dec)

**Decision.** 2 to 12 choices per item, each with its own price and stock; with choices, the item-wide stock is not used. A choice's name is copied onto the order, so a later rename doesn't change receipts. Prices can be in her own money per choice. The page says "from" the cheapest when prices differ.

## ADR-221: Discount codes take money off the items, never the delivery (extras, 11 Dec)

**Decision.** Percent (1 to 90) or a fixed amount in the item's asset or her own currency (converted at the charging rate, rounded down), with an optional item, use limit and end date. A use counts once an order is paid or being paid; the code is re-checked under a lock. The total stays at or above the 1-unit minimum, and Tsunagu's 1% is on what the buyer pays. The code's name is shown only to buyer and seller on the receipt. Wrong codes are throttled (20 a minute per address and creator).

## ADR-222: A plain link block (extras, 11 Dec)

**Decision.** A title, a web address and one of eight icons. Only http and https without credentials, stored normalised. It opens in a new tab with `noopener noreferrer nofollow ugc` and names the site on the page. It takes no payment and no local pricing.

## ADR-223: Orders and goals keep the organizer's own-money price (extras, 11 Dec)

**Decision.** The forms take her own currency. The server converts at today's rate and fixes the asset amount for the order's life, because held money can't follow the rate; a figure more than 2% off what she saw is refused. Her price is shown first, with the amount named as fixed when it opened, never "today". Replaces ROADMAP's earlier "group orders stay in a fixed CKB or RUSD price".

## ADR-224: Files on club posts are encrypted on the device, with the key held sealed by the server (extras, 11 Dec)

**Decision.** The creator's browser encrypts the file in the unlock format; the content key is kept by the server sealed with `TOKEN_KEY`, apart from the ciphertext, and goes only to people who may read that post. This weakens ADR-20 ("Tsunagu can't open the file") for post files only, and the composer says Tsunagu could open them. End to end would need her device to re-seal every post for every new member. Removing the post removes the file. Known gap: a file uploaded for a post that then fails to publish stays until removed.

## ADR-225: Settle-up shares can be exact amounts (extras, 11 Dec)

**Decision.** One share per person sharing, none negative, adding up to the amount, not all zero. Equal shares remain the default.

## ADR-226: Creators can block askers; askers can rate a delivered request (extras, 11 Dec)

**Decision.** A block stops new requests before any money is held and never declines or keeps money. Ratings are helpful or not helpful, shown only as a count on the request page, never with names.

## ADR-227: The coordinator's decisions after the 11 Dec audits

Taken before the fixes began (`audit/README.md`):
- **Front door.** Group orders and goals ("money that waits") lead, on the landing and in the app. "Every way to get paid" comes second (ADR-180, ADR-190).
- **Audience.** Group-order organizers first, creators second. PRD §2's audience is read in that order.
- **Fee.** 1% on each payment. The audits' pricing changes (2% on filled orders, a Pro plan) are not adopted without user evidence. There is no Pro plan.
- **Fans are not creators.** Someone who arrives to pay gets a fan account with no handle and no public page (ADR-170).
- **Trust words.** The copy says what Fiber's hosted LSP really gives: the money stays in the person's own pocket and the hub can't spend it, but the hub can close a channel, and held money shows as returned the next time the pocket opens (ADR-182).
- **No fabricated proof.** No invented users, testimonials, logos or numbers. Real-user evidence, the team, the hosted URL, the video and the submission stay with the founder.

## ADR-228: The longest deadline is 12 days; the code is the source (docs pass, 11 Dec)

**Decision.** An order's, goal's or request's deadline is at most `MAX_HOLD_DAYS` = 12 days away (`packages/core/src/rules.ts`), because a hold must also cover a day of grace and a 20-hour routing margin, and Fiber refuses any lock longer than 14 days (`MAX_TLC_EXPIRY_LIMIT_MS`). Documents that said 13 or 14 days for the deadline are corrected; "14 days" is used only for Fiber's cap on a hold's lock. Every page reads both numbers from core.

## ADR-229: One vocabulary for money and addresses (UI polish round, 15–16 Dec)

**Decision.** Every screen, the landing page and the README use the same few words. A payment's state is Paid, Held, Returned or Unpaid. The person's sign-in is a "passkey". Fans see "Treat" for a tip, and creators see "tip" and "Tips". Channel, hub and invoice are kept out of the interface. A held payment's promise is one shared sentence (`COMES_BACK` in `app/_ui/reassure.ts`). Wherever an address is shown as a link someone reads, copies or claims, it is written `mytsunagu.online/name`. `tsunagu/name` stays only as a short name: a page title, a share title, or "no one has the name".

**Why.** Across 81 spec files and three audits, the same thing showed up in different words on different screens ("by itself", "nothing to claim", "in the middle", "tsunagu/name" beside "mytsunagu.online/name"). A reader had to work out whether they meant the same thing. Fewer, fixed words remove that work, and a real address can be typed into a browser as it stands.

**Evidence.** The e2e specs assert the exact copy (`landing`, `site-pages`, `fan-account`, `stats`, `states`), so a later wording drift fails a test.

## ADR-230: A passkey without PRF can keep its pocket's backup key in the browser (17 Dec)

**Context.** Testers on desktop browsers made a passkey that signs in but returns no PRF output, so
"Open my pocket" could never work for them. Judging is done on desktop. Some managers (Windows Hello
before Chrome 147) also support PRF without saying so when the passkey is made.

**Decision.** Sign-up no longer trusts the `prf.enabled` flag alone: when it is missing it asks the
new passkey once, locally, for the PRF output a pocket needs. Only if that also fails does the
person choose: keep the backup key in this browser, or try another passkey (Google Password
Manager, iCloud Keychain, a phone over the QR code). Keeping it makes 32 random bytes, derives the
key with the same HKDF as `kitKeyFromPrf`, and stores it as a non-extractable CryptoKey in IndexedDB
under the passkey's id (`lib/device-kit.ts`). `unlockKitKey` uses it when the passkey gives no PRF.
The server still sees only ciphertext and the passkey check (step-up) is unchanged.

**Trade-off, stated on screen.** That backup opens only in this browser, so a lost browser cannot
recover the pocket elsewhere; the screen says to keep small amounts in it.

**Proof.** `e2e/fan-account.spec.ts` (no-PRF passkey keeps the key, opens a pocket, pays a treat) and
`e2e/auth.spec.ts` (the no-PRF screen, no account until a choice is made). Real Windows Hello and
other desktop managers: NOT VERIFIED on hardware.
