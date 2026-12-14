# Payments across a Fiber node Tsunagu does not run

Date: 11 Dec 2026 (UTC). Network: CKB testnet, Fiber v0.11.0-rc2. ADR-158. Copied from the project workspace (`research/public-network-proof.md`).

## What was shown

Until 11 Dec every Fiber node in Tsunagu's testnet proof was Tsunagu's own. Then:

1. Tsunagu's testnet hub opened a **public** channel to Fiber's public testnet node **bottle**
   (listed in fiber-docs `quick-start/network-resources.mdx`). Bottle accepted and put in 150 CKB.
2. An outside Fiber node (ours, standing in for an app or agent, ADR-22) opened a public channel to
   bottle. Bottle again put in 150 CKB.
3. With the outside node's direct channel to the hub switched off (`update_channel enabled:false`),
   three payments had to cross bottle, and all succeeded:
   - outside node -> **bottle** -> hub: a 5 CKB invoice of the hub; bottle charged 0.005 CKB.
   - outside node -> **bottle** -> hub -> **a pocket**, twice (two pockets): a 10 CKB invoice the
     pocket made (`Fibt`, trampoline hint to the hub), fee 0.05 CKB each. The pocket is the real
     WASM signer as a hosted tenant on the hub, funded from a QA wallet; its own signer accepted the
     payment and released the secret. The second pocket then took everything out cooperatively:
     209.99999472 CKB back to the QA wallet.

rc2's `get_payment` carries no route, so the route is read from channel balances: each time the
outside node's channel to bottle paid the amount plus fee, the hub's channel to bottle received it,
and the outside node's direct channel to the hub did not move.

## Nodes

| Node | Who runs it | Pubkey |
|---|---|---|
| bottle, Fiber public testnet node | the Fiber team | `02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71` |
| bracer, Fiber public testnet node (connected, no channel) | the Fiber team | `0291a6576bd5a94bd74b27080a48340875338fff9f6d6361fe6b8db8d0d1912fcc` |
| Tsunagu testnet hub | Tsunagu | `027c15494c20a3f791afdb9a0f0385e712753d32e17c05b1bc69462e83524191a1` |
| Outside agent node | Tsunagu (stand-in for a third-party app) | `02a5bf888c99ad765deb1ebef580b8aa48fce6a79715159e1cd0c60d8d7044b23a` |
| Pocket 1 (hosted tenant) | its own WASM signer | tenant `80a09f853cced62d9c663d3682da8446118dcd2cd73d1338491b0745257b08ed`, node key `02a3f33fd5bf851f5b93fee0cb6bc7ded864b818b94baa7fdd57f02ffdbd326d97` |
| Pocket 2 (hosted tenant) | its own WASM signer | node key `024d61c81ee44e88ead8db4e3f59fa49d9b63c07881db00bbc1af1c1f58f93e4ec` |

## Channels and on-chain transactions (all committed on testnet)

| Channel | Id | Funding transaction |
|---|---|---|
| hub <-> bottle, public, hub 600 + bottle 150 CKB | `0xe586d579fe75b96ea4ab1fcdd1ec0f7aea06e30169a33e1e1d6b95dc627acb9f` | `0x9ebc4f62facad82ab6b57b5af0179147332267b25bc904fcacd0819df4acb3f0` |
| outside <-> bottle, public, outside 600 + bottle 150 CKB | `0xb00705f04281e2fc01b715e632b0c80a8a5b10bd752b0204d63298eab44f3e95` | `0xa5e50ff94730cb7521ad7712658dfe985b3bb08b4c900b4e564d134856cccecd` |
| pocket 1 <-> hub, private, 200 CKB from a QA wallet | `0xdfa09b4caaa34f8e1492064a91076b41048b586ccd38c89fc3630de158ed5474` | `0xa752578d41b2b54464bc8e7a0c5fc3d836ea609dcf26e4f97e54916227d86a2c` |
| pocket 2 <-> hub, private, 200 CKB from a QA wallet | `0x6e5344c973d4d371b3e827cb7db46b51502a18a5be43cd6d50307d2d9376b4a4` | `0x4da187a91e17a8c70b374a6717968aa7587c1759b1c608678c8d4577acc720c6`; closed cooperatively by `0x0f71eb2bc931e1006d151d080f8f44e63f813ec493f338623adbaee14c8c2071` (209.99999472 CKB to the QA wallet) |
| outside <-> hub (switched off for the payments; unchanged by them) | `0xe9cb61ef67a8836aa21f58e3e6b01a32b662220870b30f3767a126605b8ddc49` | existing (ADR-22 proof) |

## Payments

| Payment hash | Path | Amount | Fee | Result |
|---|---|---|---|---|
| `0x62114acfe4fd57f2a5dd6ac5ba3760fa1cfe92be3f9e8d7da216be2cae904069` | outside -> bottle -> hub | 5 CKB | 0.005 CKB | Success; hub invoice Paid |
| `0xd91e310b1a5eddbde179b54cb143a0eaa1225596c20af84eb09fa7d44731b011` | outside -> bottle -> hub -> pocket 1 | 10 CKB | 0.05 CKB | Success; pocket 1 at 110 CKB |
| `0xcf03a468cd4f9f4c0a7c8c9c4753fdb5da10a53db6760f17afafb17d82f789d6` | outside -> bottle -> hub -> pocket 2 | 10 CKB | 0.05 CKB | Success; pocket 2 at 110 CKB, then taken out |

Balances (shannons) read from the nodes:

| When | hub's side, hub<->bottle | outside's side, outside<->bottle | outside's side, outside<->hub |
|---|---|---|---|
| opened | 50,000,000,000 | 50,000,000,000 | 89,990,050,500 |
| after the hub payment | 50,500,000,000 | 49,499,500,000 | 89,990,050,500 |
| after pocket 1 | 51,503,995,000 | 48,494,500,000 | 89,990,050,500 |
| after pocket 2 | 52,507,990,000 | 47,489,500,000 | 89,990,050,500 |

## How to repeat

- Channels: `connect_peer` and `open_channel {public: true}` from the hub's operator RPC and from the
  outside node, to bottle's native address `/dns4/bottle.fiber.channel/tcp/8119/p2p/QmXen3eUHhywmutEzydCsW4hXBoeVmdET2FJvMX69XJ1Eo`.
- Pocket leg: in `packages/pocket`, `TSUNAGU_LIVE_TESTNET=<testnet settings file> npx vitest run
  test/live/public-network.live.test.ts` (needs the two public channels and the outside node on
  127.0.0.1:28237). It asserts Success, that the outside node's channel to bottle paid at least the
  amount, and that its direct channel to the hub did not move; then it takes the money out.

## Limits and what is NOT shown

- The outside node is Tsunagu's own; only bottle is a third party. No payment came from, or went to,
  a wallet Tsunagu does not control.
- No payment went from a pocket out to an invoice of a node Tsunagu does not run.
- Pocket 1's keys lived only in the first test process (the test did not yet take money out), so its
  110 CKB of QA testnet funds can no longer be signed for; its channel stays open at the hub. Testnet
  funds only; the test now takes the money out before it ends (pocket 2).
- Whether other nodes' graphs list the hub (`graph_nodes`) was not read: the hub's operator token has
  no graph right.
