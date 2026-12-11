# Tsunagu: roadmap

What comes next, in order, with what each step unlocks. Group-order organizers are the first
audience; creators come second. The fee stays 1% until real users show a reason to change it. What
is built and proven is in [TECHNICAL.md](TECHNICAL.md); what is not proven is in
[NOT-VERIFIED.md](NOT-VERIFIED.md).

## 1. Real people on the public testnet

**Business**
- Host it on a public https address (the deployment and its go-live checklist are in `deploy/`).
- Interview 15 group-order organizers about their last order: how they collected, what went wrong,
  what a joiner asked before paying.
- Run concierge dress rehearsals with organizers from the CKB, Nervos and Fiber community, who
  already hold CKB, and their real joiners: real accounts, real fills and releases.
- Report only real accounts (the operator page already excludes test accounts): organizers who ran
  an order to a fill or a release, fill rate and time to fill, joiners per order, how far joiners get
  in setting up a pocket, joiners who start an order of their own, repeat organizers.

**Engineering**
- Size hub room by role in the running hubs (built, ADR-156; the running hubs still auto-accept).
- Web Push on real phones and JoyID's own window with a person's passkey; Safari and Firefox.
- A testnet rerun of the force-close recovery and of a payer coming back after a long absence.

## 2. Paying without crypto

The largest adoption blocker: a joiner needs a CKB wallet and CKB.
- **Lightning on testnet** (gate b): a Cross-Chain Hub beside the hub with testnet wrapped BTC, then
  the Lightning specs against it. Lightning pays instant blocks today; held payments cannot use it,
  because a Lightning payment can be held for about a day only.
- **An on-ramp partner** for card or bank top-up into a pocket, chosen with a legal review of the
  first market. Some markets restrict paying with crypto at all (Indonesia's rupiah-only law).
- **RUSD on testnet** the day the Stable++ faucet works, so prices can be held in dollars.

## 3. Trust, upstream and audit

- Propose the hash-only hold authorization (`authorize_hold_invoice`) and the bounded signer state
  to Fiber's `fiber-lsp-sdk`, or move to an upstream equivalent.
- Ask Fiber for a tenant flag that holds a payment at the hub until the pocket's signer is
  connected (the away-payee race, ADR-157) and for a revocation path of a hosted pocket's own
  (ADR-154).
- Reproducible builds of the web client, so a person can check the pocket code they run.
- An external security review of the pocket runtime, the oracle and the payment paths.

## 4. Mainnet

- Fiber's stable release with the hosted LSP, then a mainnet hub with liquidity sized from the
  testnet measurements. A pinned mainnet profile exists (ADR-155); a store-migration rehearsal, token
  pins and the review above remain.
- Tips and the shop first; held money once the SDK change is upstream.
- Terms of service, a privacy policy, a content policy and a takedown process, per launch country.

## 5. Business model

- The fee is 1% of each payment, collected as the hub's routing fee; Lightning payments currently
  earn nothing. Pricing changes the audits proposed (a success fee on filled orders, an organizer
  plan) wait for evidence from real organizers.
- Track: volume moved, fee revenue, the hub capital tied up per active organizer, and support
  requests per 100 orders.
- Later, on evidence: paid receiving room for heavy sellers, and a referral share from the on-ramp
  partner.
