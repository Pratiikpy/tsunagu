# A five-minute walkthrough

The recorded version is the [3-minute film](https://youtu.be/JaTzPh3D4kc), filmed live on the public CKB
testnet. The live app is at [mytsunagu.online](https://mytsunagu.online).

Two people, each in their own browser profile (or device): **Hana**, who organizes a group order,
and **Ken**, who joins it. Run it on a deployment ([README](../README.md#running-it)); on the dev
chain pockets are filled by the dev funder, on testnet by the faucet. Amounts below are examples.

| Time | Who | Do | What to point out |
|---|---|---|---|
| 0:00 | anyone | Open the landing page | The promise first: "Nobody's charged until the order fills". The status line says this is test money. The comparison table names where the money sits with a bank transfer, PayPal and a Ko-fi goal |
| 0:30 | Hana | **Claim your link**, make a passkey, then **Open my pocket** in the guided start | No seed phrase. The pocket's keys are made in the browser; on testnet the faucet fills the wallet and the wallet funds the pocket's Fiber channel |
| 1:15 | Hana | Home → Add → **New group order**: a price per person (in her own money if she likes), places, a choice (size), one question, a closing date; **Publish group order**, then **Share** | The price is fixed in CKB at publishing (ADR-223). The share card has a short link, a QR code and an embed |
| 1:45 | Ken | Open Hana's link, sign up as a fan (no page of his own), set up his pocket, pick a size, answer the question, **Hold … and join** | The join screen says what the hold covers and what it doesn't (delivery). After joining: "held, not sent". Ken's money is locked in Ken's own channel; Hana's balance has not moved |
| 2:30 | Hana | Order screen: the joiners, their answers, the CSV. When the target is met, **Confirm and charge everyone** | Only now does money move: each hold is released to Hana with the oracle's signature. Each joiner pays the price; Hana receives it less 1% |
| 3:15 | anyone | On the public order page, open **Check it filled, yourself** → **Check the proof** | The oracle's signature on "this order filled" is verified in the reader's own browser with the pocket's Rust code |
| 3:35 | Ken | A second order that doesn't fill: Hana taps **Close early and refund everyone** | Ken's held money is released back into his own pocket; nothing was charged, nobody had to ask |
| 4:00 | Ken | Send Hana a treat with a note from her page; open the receipt | An instant payment in a few seconds; the receipt shows what was paid, its worth at that moment and what reached her, read from the hub |
| 4:20 | Hana | Pocket → **Take money out** | A cooperative channel close to the address the money came from, with the transaction |
| 4:40 | a developer | `curl -i https://<host>/api/x/<handle>` against a creator with access for apps switched on | `402 Payment Required` with a Fiber invoice; pay it from any Fiber node, call again with the preimage, get one answer ([/developers](../apps/web/app/developers/page.tsx)) |

What this walkthrough does not show, and where it is proven instead: lost-phone recovery
(`e2e/recovery.spec.ts`), the hub force-closing a pocket and the pocket bringing its money home
([evidence/force-close.md](evidence/force-close.md)), payments across Fiber's public node
([evidence/public-network.md](evidence/public-network.md)), and paying with Bitcoin Lightning, which
runs on the dev chain only (`e2e/lightning.spec.ts`).
