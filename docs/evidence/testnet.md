# On the public CKB testnet

Tsunagu's own hub: a release build of Fiber v0.11.0-rc2 with the hosted LSP, node id
`027c15494c20a3f791afdb9a0f0385e712753d32e17c05b1bc69462e83524191a1`, funded from the Nervos faucet.
The app reads the public testnet RPC. Each run below is an end-to-end spec unless named otherwise;
every amount was read from the hub or the chain. Where only a prefix of a transaction hash was
recorded at the time, the prefix is given as recorded.

## Runs

| Date | What ran | Result |
|---|---|---|
| 5 Dec | `e2e/testnet.spec.ts`, three journeys: two wallets fill 200 CKB pockets; a 5 CKB treat lands; the fan takes 95 CKB out; a three-person group order with held payments (nothing reached the organizer until it filled; organizer +3 × 19.8 CKB, each joiner −20 CKB); an encrypted unlock sold for 3 CKB and opened byte for byte; a 10 CKB commission held, delivered with an encrypted file and paid on delivery | Passed. Funding transactions `0x8e79c255…feed26` and `0xeb1487a5…0f36f4`; the take-out closing transaction `0x13fbbbfb…9ba4ff` paid 194.99999472 CKB (95 + the 100 CKB reserve − 0.0000053 fee) to the fan's own wallet |
| 6 Dec | Each feature's spec against the testnet hub: add money, question, goal, group order (fills and settles; closed early; deadline passes unfilled), invoice, membership, chapters, not enough and the receive limit, stream overlay, commission, booking, settle-up, shop, split, stats, unlock, a price set in US dollars, and the apps API paid over HTTP 402 by an outside Fiber node with its own channel to the hub | Passed. The first full run had 12 passed, 5 failed and 1 skipped; each failure was diagnosed (a gateway timeout, the hub out of coins, the receive limit, the helper below the hub's minimum, a rebuild during the run) and its rerun passed |
| 6 and 7 Dec | Lost-phone recovery (`e2e/recovery.spec.ts`): a pocket's browser storage wiped, only the passkey kept; the kit restored recovery-only; the hub force-closed | The owner's wallet received 504.94998543 CKB (the 404.95 balance plus the 100 CKB set aside, less a 0.0000146 CKB fee). Commitment `0x46e9ae03089b61c4b4721d2b8ddd9cb8d11663efc6d5a17bf73962d9b5e1001c`, settlement `0x10e0e9a7aea6732da5a087c4c2067e2841139af02dae61735484b68767706134`. These transactions are the fixture for the recovery walk's unit tests (`packages/core/test/fixtures/recovery-testnet.json`). A later run's final step, opening a new pocket on the same device, stalled on public-RPC failures; fixed with bounded retries, not rerun on testnet |
| 8 Dec | T-4 and T-5 (`e2e/hold-timeouts.spec.ts`, then a hub observer) | T-4, the organizer never returns: the hub force-closed her channel about 160 minutes before the hold's lock expired. The payer's held 10 CKB stayed committed in the payer's own channel past its expiry: it comes back when the payer's pocket opens, or through recovery. T-5, the payer away when the payment settles: the hub force-closed the payer's channel before the lock expired; the payer's own settlement was not observed (its browser was lost in a machine restart) |
| 9 Dec | Hub contribution raised to 1,000 CKB per pocket; its funds split into 60 coins of 1,100 CKB (`0x04af08c8…0f00`); `e2e/testnet.spec.ts` and the site pages | 6 passed |
| 9 Dec | The guided start asked the testnet faucet for a new person's CKB | Faucet transaction `0x80d14261…bda8dd` |
| 10 Dec | `TSUNAGU_TESTNET=1 npx playwright test e2e/testnet.spec.ts` on the current build | 3 passed (13.7 min) |
| 11 Dec | Payments across Fiber's public node `bottle` | See [public-network.md](public-network.md) |

## Not run on testnet

RUSD (the Stable++ faucet is broken for everyone), Lightning and keepsakes (off there until gate b,
ADR-104), push delivery, the 21-payment timing run, the pledge-refund edge case and a hub force
close recovered by the pocket (proven on the dev chain, [force-close.md](force-close.md)).
