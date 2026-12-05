# Tsunagu: roadmap

What comes next, in order. Each step names what it unlocks. What is already built and proven is in
[TECHNICAL.md](TECHNICAL.md).

## 1. Public testnet, every feature

- Host the app and its worker on a public HTTPS origin beside Tsunagu's testnet hub.
- Run every feature end to end on testnet as real users, as treats, take-out and group orders
  already have: goals, questions, commissions, bookings, unlocks, the shop, invoices, memberships,
  splits, settle-up, chapters, the helper and the apps API.
- Run the JoyID funding window and Web Push on real phones (Android and an iPhone added to the
  Home Screen).

## 2. Stablecoin prices

- Accept RUSD alongside CKB as soon as testnet RUSD is available: Fiber channels carry xUDT
  assets, and the pocket and payment requests already record an asset per payment.
- Let creators set prices in their own currency, converted per payment at the time it is made.
  For held payments (group orders, goals, requests) this needs a rule for rate changes while money
  waits; the honest options are a stablecoin price or a rate fixed when the hold starts.

## 3. Trust, upstream and audit

- Propose `authorize_hold_invoice` (the ~20-line hash-only hold authorization the provable holds
  need) to `fiber-lsp-sdk`, or move to an upstream equivalent if Fiber adds one.
- Reproducible builds of the web client and subresource integrity for the pocket's WASM, so a
  person can check the code their pocket runs.
- An external security review of the pocket runtime, the oracle and the payment paths.

## 4. Getting money in and out locally

- Cash-out to local money through a partner, and top-up from local payment methods, so people who
  hold no crypto can use Tsunagu end to end. The partner route is not yet chosen.

## 5. Mainnet

- Fiber's stable release with the hosted LSP, then mainnet hubs with liquidity sized from the
  testnet load measurements (each pocket's inbound room bounds how much it can hold at once).
