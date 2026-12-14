# A hub force close, recovered by the pocket

Date: 11 Dec 2026. Network: the local CKB dev chain with a release build of Fiber v0.11.0-rc2.
Decision: ADR-152.

## Why it matters

Tsunagu's hub can close any pocket's channel on chain without the pocket (`shutdown_channel` with
`force`), and does so by itself shortly before a held payment's lock expires while a party is away.
The pocket's share of a force-closed channel can only be settled with the pocket's own settlement
key, so until 11 Dec a pocket closed this way left its money on chain with nothing to bring it home,
while the screen said it had gone back. Now a live pocket answers the hub's watchtower with its own
settlement signature, to the exit script recorded when it opened, and reads from the chain where the
money is: closing, the safety wait, returning, returned, with the transactions that paid.

## The run (`packages/pocket/test/live/force-close.live.test.ts`, run 5, 82 s)

| Step | Value |
|---|---|
| Channel the hub force-closed | `0xc111be892df970aa39a0dc15943873f53a3dd56338719a7f0f65a289b6588ddd` |
| Commitment transaction | `0x3b98732f746f17540b831ce144cf6385b1aad6fe5aad0a06f2654307cbfb50aa` |
| Settlement signed by the live pocket's serving loop | `0x7f617be6c750a81739b55b51788d2821a777094fbbe9de647ea5e3f389b3f7b7` |
| Paid to the pocket's shutdown script | 199.99998543 CKB |
| Check | The script's on-chain capacity grew by exactly what the pocket reported |

Runs 1 to 4 failed on harness issues that were then fixed: the watchtower status tag (`type` in
rc2), the dev chain not mining, an aborted funding (ADR-27), and the pocket's stale view of its own
close, which is now read from the chain.

## In the product (`apps/web/e2e/force-close.spec.ts`, 11 Dec, 57 s)

The pocket screen showed the closure and then "Your CKB is back in your wallet: 499.99998543 CKB
arrived at the address your money came from", with the settlement transaction linked; the chain
delta matched.

## Not shown

The same on the public testnet. A pocket that nobody opens is not watched: its money waits on chain,
safe, until the pocket is opened. If a dishonest hub broadcast an old channel state, nothing
punishes it unless the pocket acts within the commitment delay (one epoch); rc2 gives a hosted
pocket no revocation path of its own (ADR-154).
