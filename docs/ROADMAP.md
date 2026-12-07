# Tsunagu: roadmap

What comes next, in order. Each step names what it unlocks. What is already built and proven is in
[TECHNICAL.md](TECHNICAL.md), including the exact list of what is not done.

## 1. Public host and real devices

- Host the app and its worker on a public https origin beside Tsunagu's testnet hub. The Docker
  deployment is tested (see [deploy/README.md](../deploy/README.md)); there is no public server yet.
- Switch the testnet hub to a 1,000 CKB contribution per pocket once the held-money experiment on it
  has ended (ADR-23), so a new pocket can take a payment of about $1.80 instead of about $0.36.
- Run Web Push on real phones (Android, and an iPhone with the page added to the Home Screen), and
  the JoyID funding window with a person's own passkey. Both are built and have only been run
  against stand-ins.

## 2. RUSD on the public testnet

RUSD is built for every block that takes payment except settle-up, and proven on the dev chain with
its own test token (`e2e/rusd*.spec.ts`). What is left:

- Run it on testnet the day the Stable++ faucet works: fund the hub with RUSD, add RUSD to a pocket
  through a wallet, and repeat the RUSD specs against the testnet hub. Until then the testnet script
  taken from Fiber's testnet config has never been exercised.
- Report to Fiber the race that makes its hub sometimes abort an opening after refusing its own
  funding transaction (45 of 1,577 dev openings; the analysis is in the planning notes, ADR-27, and
  was not reproduced in a Fiber test). The app's automatic retry is tested against a stand-in pocket only, not against a real abort.
- Prove recovery of a lost phone's pocket that holds RUSD through the app, and a settlement paid from
  the fee reserve on chain.
- Let settle-up run in RUSD, and configure RUSD for mainnet (its script is not set there).
- Group orders and goals stay in a fixed CKB or RUSD price. A price in local money would need a rule
  for rate changes while money is held; the honest options are a stablecoin price (now possible with
  RUSD) or a rate fixed when the hold starts.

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
  testnet load measurements (each pocket's inbound room bounds how much it can hold at once; RUSD
  pockets need the hub to hold RUSD as well).
