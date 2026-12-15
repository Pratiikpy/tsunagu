# Not verified

Every claim about Tsunagu that has not been proven by a run whose result was read. Everything else
in these documents names its proof. As of commit `a6d301b`, after the full end-to-end regression and the reruns of its
failures.

## Money on Fiber and CKB

- **RUSD on the public testnet.** The Stable++ faucet that issues testnet RUSD fails for everyone, so
  no testnet RUSD could be obtained. RUSD is proven on the dev chain with its own test token. The
  testnet RUSD script taken from Fiber's testnet config has never been exercised. Mainnet RUSD is not
  configured.
- **RUSD parts with no run:** commissions and bookings in RUSD, a RUSD order passing its deadline
  unfilled, a settlement paid from the fee reserve on chain (unit-tested only), and the automatic
  retry of a token opening against a real hub abort (tested against a stand-in, ADR-27).
- **Lightning on testnet and mainnet** (gate b, ADR-104), several Lightning swaps at once, a creator
  away longer than a Lightning checkout's lifetime against a real bridge, and a bridge node that
  requires a token.
- **Keepsakes** on testnet and mainnet, with JoyID in a browser, limited-edition keepsakes end to
  end, a gift paid from the keepsake's own 1 CKB (unit test only) and many mints at once.
- **A hub force close on testnet.** The pocket's own on-chain settlement is proven on the dev chain
  (`e2e/force-close.spec.ts`); on testnet it is not. T-5 (the payer away when the payment settles):
  the payer's pocket was lost in a machine restart, so its settlement was not observed.
- **Held money after a lost phone, end to end.** The long run was lost to a disk failure and not
  restarted; the rule is checked from code and from real recoveries. The fee-reserve top-up during a
  recovery is unit-tested only. Opening a new pocket on testnet right after a recovery stalled twice
  on public-RPC failures; the fix (bounded retries) was not rerun on testnet.
- **Hub token renewal** against a hub with a really expired 30-day token (ADR-151; tested with a
  moved clock).
- **Role-based hub contributions** (ADR-156) against a real hub: the running dev and testnet hubs
  still auto-accept with a fixed amount.
- **`store_sync_writes`** on the running testnet hub (it predates the setting), and payment latency
  with it on.
- **An order run to its full 12-day deadline.** The specs use 3- and 5-day deadlines; the limit
  follows from Fiber's source.
- **More than ten people paying at once**, more than 40 payments to one creator inside one refill of
  her payment slots, and sustained load. The memory cost of many awake pocket runtimes on one hub.
- **Payments with a third party at both ends.** The public-network proof crossed Fiber's node
  `bottle`, but the paying node was Tsunagu's own, and no pocket has paid out to a node Tsunagu does
  not run.

## People, devices and browsers

- Passkeys synced across two real devices (tests use one browser's virtual authenticator).
- JoyID's own signing window (refuses automated passkeys; a CCC key signer stands in).
- Web Push shown on a real phone (tests use a stand-in push service).
- A real screen reader. Safari and Firefox rendering.
- Two tabs open on one pocket at once.
- Email sent through a real mail server (tests use the dev outbox).

## Operations

- The public site (mytsunagu.online) is served from a single machine through a Cloudflare tunnel,
  not from the Docker deployment: its uptime is that machine's. `setup.sh` and `docker compose up`
  were run end to end on 6 Dec and not since the compose file gained healthchecks, pruning and backups.
- The containers' healthchecks running in Docker; alert delivery to a real Slack, Discord or Sentry
  project; a real fnn store migration; a database and media restore drill (the hub restore drill
  passed); security headers on a live URL.
- **The hub's watchtower signing limit at scale.** fnn v0.11.0-rc2 holds at most 64 external
  signing requests across all pockets at once (`MAX_PENDING_EXTERNAL_SIGNING_REQUESTS_GLOBAL`,
  `watchtower/actor.rs`); a request no one signs expires after the watchtower hold and is retried with
  backoff. On 14 Dec the dev hub, after about 4,900 test accounts and many recoveries abandoned
  mid-test, sat at that limit, and a new lost-phone recovery was skipped ("global cap reached") until
  slots freed. How a public hub behaves when many owners start a recovery and never sign is not
  measured; the limit is fnn's and cannot be raised from Tsunagu.
- The landing's Lighthouse performance after the 11 Dec site changes (one run on a loaded machine:
  77, against 91 before; not separated from noise).

## Security

- That the bundled `@joyid/ckb` code never calls `elliptic`'s signing (advisory GHSA-848j-6mx2-7j84,
  no patched release).
- The upload quota's one-at-a-time queue under real load.
- Early settlement by an organizer together with Tsunagu: detectable, not preventable.

## End-to-end specs not green on the final build

- `recovery-rusd` (a lost phone with CKB and RUSD): BLOCKED on the dev hub, which sits at fnn's
  watchtower signing limit (see Operations). It passed on 11 Dec on the branch that added it; the
  CKB-only `recovery` spec passes on the final build.
- Pocket openings on the dev hub occasionally miss the specs' three-minute wait while the hub checks
  thousands of old test channels against the CKB node at once (its log shows the node refusing
  requests). A rerun passes; a quieter, public hub was not measured.
