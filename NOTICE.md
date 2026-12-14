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

## Fonts (SIL Open Font License 1.1)

`apps/web/app/fonts` holds subsets of Mochiy Pop One (Copyright 2020 The Mochiypop Project Authors),
Zen Maru Gothic (Copyright 2021 The Zen Maru Gothic Project Authors) and Klee One (Copyright 2020 The
Klee Project Authors), from [google/fonts](https://github.com/google/fonts). Each is
reduced to Latin, currency signs and the Japanese characters the app shows by
`scripts/jp-font-subset.py`. The licences are beside them (`OFL-*.txt`).

## Packages

The npm and Cargo dependencies are used under their own licences, as pinned in `pnpm-lock.yaml`
and `packages/pocket/rust/Cargo.lock`. None is copied into this repository except the SDK above.
