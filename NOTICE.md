# Notices

## Fiber `fiber-lsp-sdk` (MIT)

`packages/pocket/rust/sdk` is a modified copy of `crates/fiber-lsp-sdk` from
[nervosnetwork/fiber](https://github.com/nervosnetwork/fiber) at tag `v0.11.0-rc2`,
Copyright (c) 2024-2026 Nervos Foundation, used under the MIT License
(`packages/pocket/rust/sdk/LICENSE-FIBER`).

Changes made for Tsunagu, each marked `Tsunagu` in the source:

- `ChannelSigner::authorize_hold_invoice`: authorize an inbound payment by hash, without the
  preimage, so a hold can be held and later released or refunded.
- Signer-state pruning:
  - drop the recovery records, nonce seeds and signed-request entries of revoked commitments;
  - archive completed revocations to their own store keys, with `archived_upto` (store format 7);
  - cap the retry lists;
  - compact TLCs retired in both lanes to a per-direction maximum id plus one small record per
    payment hash, and drop final authorized payments.
- `ChannelSigner::state_stats`: a read-only size breakdown, for measurement.
- A `snapshot` feature exposing `MemoryStore::snapshot`/`from_snapshot` for the recovery kit.
- Tests: hash-only hold authorization, and `signer_state_stays_bounded`.
