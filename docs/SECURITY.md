# Tsunagu: security and threat model

> Copied from the project workspace for readers of this repository. Paths under `audit/`, `research/`, `qa/`, `testnet/` and `docs/` outside this folder name that workspace.

Status: draft 3, 11 December 2026 (audit 09 fixes; audit 06 follow-up, `audit/FIX-security-2.md`). It covers the design in [TECHNICAL.md](TECHNICAL.md) (in full, the workspace's ARCHITECTURE.md). The hub runs release-candidate software (fnn v0.11.0-rc2), whose own notes say not to use it on mainnet. Nothing here makes it safe for real funds before Fiber's final release and an independent review.

## 1. What must never happen

1. A user loses money they did not agree to pay.
2. Held money is released to a creator without the condition being met.
3. Tsunagu, or anyone who compromises Tsunagu's servers, moves a user's funds.
4. The interface shows a money status that the hub does not confirm.

## 2. Assets and where they live

| Asset | Location | Protection |
|---|---|---|
| Pocket root key and channel signing keys | The user's browser (IndexedDB) | Never sent to a server in plaintext. Web Locks for single-writer access. An encrypted recovery kit (passkey PRF, AES-GCM) is saved automatically before every channel signature (ADR-14); a restored kit is recovery-only |
| Hold secrets (preimages) | The creator's browser | Never sent before the SDK's release check passes. Settling sends the secret to the hub through Tsunagu's server, so the operator learns each secret once its payment completes (ADR-150) |
| Tenant tokens | Server, encrypted at rest | Cannot move funds without the user's signatures. Revoked by epoch (`lsp_revoke_tenant_tokens`, which ends every token the tenant holds): starting a lost-phone recovery revokes them before the recovering page registers, so the lost device's token stops working and the new one lives (ADR-212). Expire after 30 days (`token_ttl_secs`); the pocket renews its own a week ahead and on a refused call, with a fresh RootSigner proof (`/api/pocket/token`, ADR-151) |
| Operator token and Biscuit private key | Hub gateway host only | Never in a browser bundle or a log. File permissions restricted to the service account |
| Hub channel funds (Tsunagu's liquidity) | Hub | Host hardening; synchronous disk writes (`store_sync_writes: true` in `deploy/hub/config.testnet.yml`; NOT VERIFIED on the running testnet hub, which predates it); watchtower; backups that are never restored stale; a bounded contribution per pocket by role (ADR-156) |
| Content keys | Wrapped under payment secrets and the creator's key | The server stores ciphertext and wraps only. After a sale the operator also holds that payment's secret, so it can open that file (ADR-150) |
| Personal data | PostgreSQL | Minimal collection. No names or emails are required to pay. An email address is optional, verified by a six-digit code, and removable; a real send's outbox row withholds the code (ADR-196, ADR-214). A group-order joiner's answer to the organizer's question is shown to the organizer only |

## 3. Threats and mitigations

### 3.1 Malicious or compromised Tsunagu server

| Threat | Mitigation | Residual risk |
|---|---|---|
| Server swaps the invoice so the fan pays someone else or a different amount | The pocket decodes the invoice itself. It compares payee and amount with what the page displayed, and authorizes the exact first-hop amount in the SDK before sending | The page itself is served by Tsunagu, so a malicious build could lie consistently. Mitigation: reproducible builds and an open-source client. Not solved by design |
| Server asks the creator's pocket to settle an unfilled order | The pocket counts held participants from its own hub reads before settling, and shows the creator the count | A lying hub *and* server together could misreport. The creator loses nothing; fans would be charged early. See §3.2 |
| Server asks the fan's pocket to sign something else | The SDK verifies every signing request against the locally recorded authorizations; anything else fails closed | — |
| Stolen database | Tokens are encrypted; there are no keys or secrets to steal. Messages and payment history leak | Privacy impact |

### 3.2 Malicious or compromised hub

- The hub cannot forge user signatures ([docs/lsp.md](https://github.com/nervosnetwork/fiber/blob/v0.11.0-rc2/docs/lsp.md)). It learns a hash-only secret only when the creator's pocket settles that payment (ADR-150).
- It can withhold service, and it constructs tenant invoices.
- A pocket releases a secret only after `authorize_preimage_release` verifies that the pocket could claim the payment on-chain. Its chain reads go through Tsunagu's read-only proxy and, for every read those checks rest on (`get_live_cell`, `get_transaction`, `get_header`, `get_block_by_number`), are cross-checked against a public CKB node neither Tsunagu nor the hub runs (`testnet.ckb.dev`, `mainnet.ckb.dev`; `crossCheckedCkb`, ADR-153). A disagreement fails closed. When that node is unreachable the proxy's answer is used alone, and the pocket then trusts Tsunagu's proxy. The dev chain has no second source.
- **The hub can force-close any pocket** (`shutdown_channel force`), and does so by itself before a payment's lock expires while a party is away (T-4/T-5). The pocket's share then needs the pocket's own settlement signature. Whenever Tsunagu is open, the pocket answers the hub's watchtower with it, to the exit script recorded at opening, and reads from the chain where the money is: closing, the safety wait, returning, returned with the transactions that paid the user's address (ADR-152; `packages/pocket` `answerWatchtower`, `closures`; proven on the dev chain by `test/live/force-close.live.test.ts`). A pocket nobody opens is not watched: its money waits on chain, safe, until the pocket is opened.
- **The hub is the pocket's only watchtower.** If a dishonest hub broadcast an old channel state, nothing punishes it unless the pocket itself acts within the commitment delay (one epoch, about 4 hours). The pocket reads its closures from the chain whenever it is open, but rc2 gives a hosted pocket no revocation path of its own, so this case has no answer today (ADR-154). The pocket's revocation data stays on the pocket, which limits what a dishonest hub could gain.

### 3.3 Malicious creator

| Threat | Mitigation |
|---|---|
| Takes group-order money without delivering goods | Out of scope for the protocol: once an order fills and settles, the creator is paid. Mitigations are product-level: public track record ("3 orders filled"), public receipts, reports and takedown. The promise shown to fans is about *filling*, and the copy must never imply a delivery guarantee |
| Settles before the target is reached | The creator holds the secrets, so this is technically possible. The settle action is offered only when the campaign is `filled`; an early settle is detected by reconciliation, shown publicly on the campaign, and counts against the creator. **This is a real limit of the design and must be stated honestly** |
| Never returns, leaving holds locked | Locks end at their own timeout: about 160 minutes before it, the hub force-closes the away party's channel (T-4, 8 Dec). The fan's money is then released, and the fan's pocket takes it home the next time the fan opens Tsunagu (ADR-152). The longest lock is 14 days |
| Uploads illegal content | The server stores ciphertext. Handling is by report: remove the ciphertext and the block, suspend the page |

### 3.4 Malicious fan

| Threat | Mitigation |
|---|---|
| Joins, then tries to pull money back | Impossible once held: only the creator's pocket can cancel, and the lock ends only at its timeout |
| Holds many places to block an order, then lets them fail | A hold is real locked money. Limits per person per order; the organizer can close early |
| Abusive messages | 280-character plain text; escaped on render; the creator can hide a message (her own mark, `hidden_at`; a note its fan sent privately can never be shown publicly, ADR-213); rate limits; reports |
| Fake "paid" claims | Status comes only from the hub; public receipts are verifiable |

### 3.5 Web application threats

| Threat | Mitigation |
|---|---|
| Script injection (messages, names, titles, bios) | React escaping only. No raw HTML rendering. A strict Content Security Policy with no inline scripts and an allowlist for WASM |
| A malicious script reading IndexedDB | The CSP above. No third-party scripts on pages that load the pocket. Subresource integrity for the WASM module. This is the highest-impact web risk, because the keys live in the browser |
| Cross-site request forgery | SameSite cookies; an origin check on every mutating request (in `proxy.ts`, and in the three encrypted-file upload routes, which skip the proxy so their bodies are streamed; ADR-211); idempotency keys |
| Jamming a pocket with a request it never authorized (a compromised server holds tenant tokens for the hash pool) | Every pocket accepts such a payment by hash and refunds it at once (LLD §6.3a). The payer is made whole and the channel keeps working (T-12) |
| Session theft | Passkeys only (no passwords). A session ends after 14 days unused and 30 days after it began; on https the cookie is `__Host-tsunagu_session` (ADR-210). A fresh passkey check (a step-up grant, valid only on the session it was made in) is needed to attach a pocket or helper, to save the recovery kit, and to start a lost-phone recovery (ADR-124, ADR-210, ADR-212); every payment and take-out asks the passkey (ADR-159) |
| Account enumeration through handles | Handles are public by design. Rate-limit handle checks |
| Phishing pages imitating a creator | Verified-handle display; the pocket shows the payee handle taken from the invoice it decoded |
| Insecure direct object references | Every campaign, ask, invoice, block, refund, joiner, club post and keepsake action checks ownership or membership on the server. A picture used only in members-only club posts is served to the club's readers only (ADR-213) |
| Rate and resource abuse | Per-IP limits in `proxy.ts` (a public deployment refuses to start without trusted proxy headers, ADR-125); chain reads per person (1,200 a minute) and indexer pages of at most 1,000 rows; uploads streamed under a cap with a per-creator quota checked one creator at a time, two in flight at most (ADR-126, ADR-211); a cap on open payment requests per payer; the hub's own liquidity capped per account and per day (ADR-121); new keepsake clusters capped per day (ADR-215) |

### 3.6 Key loss and device loss

- **Recovery kit (ADR-14, replaces ADR-13).**
  - Each pocket keeps an encrypted recovery kit on the server: AES-GCM under a passkey PRF key, saved before every channel signature leaves the device.
  - The server never holds plaintext.
  - A restored kit runs recovery-only: no channel (MuSig2) signing, so no nonce reuse is possible ([SDK README](https://github.com/nervosnetwork/fiber/blob/v0.11.0-rc2/crates/fiber-lsp-sdk/README.md) warns about exactly that). Its only power is on-chain settlement to the user's own CKB address.
- **Lost device:**
  - The user signs in on a new device, opens their pocket, and is told it is on another phone. They choose "I lost that phone", then "Close it and bring my money back", confirming with the passkey (the same prompt opens the backup). The server revokes the old pocket's tenant tokens, re-registers it from the backup's root key, and the hub force-closes the old channel (ADR-212).
  - The kit signs settlement, and the balance (plus the channel reserve, minus on-chain fees) reaches the user's CKB address. Verified on the dev chain in T-17.
- **Threats:**
  - Server breach: ciphertext only.
  - Passkey compromise: equivalent to device compromise.
  - Stale kit: fails closed (tested). Write-ahead saving prevents it. A kit save needs the passkey check; its version moves forward by 1 to 64, and a pocket whose failed saves ran its counter ahead saves as the server's next version instead of being refused for ever (ADR-124, ADR-216).
- The user signs in on a new device with their passkey and sets up a new pocket. Holds that were open go back to the payers.
- A thief with the unlocked device could spend the pocket. Mitigations: a passkey check before every payment above a small limit and before taking money out; a remote "close my pocket" action from another signed-in device, executed by the hub.

## 4. Operational security

- The hub's RPC listens on a private address. The gateway is the only client.
- Secrets live in a secret manager and are validated at startup. No secret is in the repository; a pre-commit scan enforces this.
- Dependencies are pinned and scanned. The Rust and JavaScript supply chains are locked (`--locked`, lockfiles).
- Backups of the hub are taken for disaster recovery only. The runbook states that a backup older than the latest signed channel state must never go live.
- Every money status change is in `audit_log` with hub evidence.
- Incident procedure: disable money actions with the global banner; revoke tenant tokens if the gateway is suspected (`lsp_revoke_tenant_tokens` per tenant, through the gateway's `revokeTenantTokens`; each pocket then renews with its own fresh proof); never "fix" a balance in the database.
- The only transaction the server relays for a pocket is its fee-reserve sweep: every input is read from the chain, and anything but plain cells under one secp256k1 key paid to one plain output is refused (ADR-217). Every script is still verified by the CKB node, whose `send_transaction` defaults to the `passthrough` outputs validator in CKB 0.210.
- `/api/ready` tells callers through the proxy which dependency fails, never why; the operator's curl on the server sees the reasons.
- The email dev outbox (`EMAIL_TRANSPORT=dev`) is ignored on an https origin.

## 5. Legal and compliance (not legal advice; NOT VERIFIED)

- Tsunagu does not hold customer funds. Operating a routing hub and an LSP may still fall under payment or virtual-asset rules in some countries.
- Some countries restrict paying with crypto or stablecoins (Indonesia is one; see market-evidence.md (workspace: `research/market-evidence.md`), E8).
- Before mainnet: a legal review per launch country, terms of service, a content policy and a takedown process.

## 6. Open security questions

1. T-4 and T-5 outcomes: the hub force-closes; the away party's pocket now settles its own share when opened (ADR-152). The on-chain claim after a testnet force close is proven on the dev chain only; on testnet it is NOT VERIFIED.
2. Whether early settlement by a creator can be prevented rather than only detected (for example, by splitting each secret between the creator and a neutral timer service). Not designed.
3. Passkey-bound encryption of the IndexedDB store (the WebAuthn PRF extension is not available in every browser).
4. Privacy from the hub: it sees every payment's parties and amount, and every payment's secret once it completes (ADR-150).
5. A watchtower independent of the hub for hosted pockets (ADR-154).

## 7. Review against this document (5 Dec 2026, dev chain build)

Each row of §3.5 and §4 checked against the code; status and proof. Re-run before any public deployment.

| Item | Status | Proof or gap |
|---|---|---|
| Strict CSP, no inline scripts, WASM allowed | **Done** | `apps/web/proxy.ts`: per-request nonce, `'strict-dynamic'`, `'wasm-unsafe-eval'`, `object-src 'none'`, `frame-ancestors 'none'` except embed cards. Inline style attributes are allowed (styles cannot run code). e2e/security.spec.ts checks the header, that every script carries the nonce, and a fresh nonce per request; every page is dynamic so nonces apply (the 404 was made dynamic for this). The full suite runs under the policy with zero console errors |
| No third-party scripts on pages that load the pocket | **Done** | None on any page; fonts are self-hosted; rates are fetched by the server |
| Subresource integrity for the WASM module | **Done** | The pocket's JavaScript glue and WebAssembly are fetched by content-addressed name and checked against SHA-256 hashes pinned in the app bundle before they run (`lib/pocket-integrity.ts`, §8) |
| Cross-site request forgery | **Done** | `SameSite=Lax`, httpOnly session cookie; `isCrossSiteMutation` (@tsunagu/core, unit-tested) refuses a mutating request whose Origin is another site or whose `Sec-Fetch-Site` is cross-site, in `proxy.ts` and in the three upload routes that skip it (`lib/upload-guard.ts`; test/proxy-matcher.test.ts checks which paths skip); buys take idempotency keys. The browser CSRF run in e2e/security.spec.ts predates the upload routes' own check (NOT VERIFIED in a browser for those three) |
| Insecure direct object references | **Checked** | Every route that changes or reveals something private checks the signed-in user against the owner (blocks, orders, asks, invoices, shop orders, splits, ledgers, memberships, unlock keys and files, chapter keys, payment requests). Routes with no sign-in are public by design: auth, public order view, handle check, contract scripts, rates, the apps API |
| Rate and resource abuse | **Partly done** | Per-client limits in `proxy.ts`: sign-in 30/min, handle checks 60/min, orders 120/min, apps API 60/min, Lightning 60/min, overlay 40/min, link previews 60/min, refunds 20/min, email codes 10/min (e2e/security.spec.ts covers the first three). An https server refuses to start without `TRUST_PROXY_HEADERS` (ADR-125). Chain reads 1,200/min per person. A cap of 20 open payment requests per payer (`lib/charge.ts`); not exercised end to end. Uploads: declared length first, streamed under a cap, a body cut short refused, quota of 2 GiB per creator, two uploads in flight per creator (unit-tested stream; quota race NOT VERIFIED under load). Hub contributions capped per account and per day; a crowd of throwaway accounts can still use up the day's contributions (ADR-121 residual). Counts live in one process; several app processes need a shared store |
| Script injection | **Done** | React escaping everywhere. `dangerouslySetInnerHTML` is used only for SVG markup the app itself generates (icons, the QR code from the item's own URL), never user text |
| Session theft | **Done** | Passkeys only; a passkey prompt opens the pocket before any payment or take-out; sliding 14-day idle and 30-day absolute sessions (auth tests); step-up grants bound to their session (auth tests); attaching a pocket, saving the kit and starting recovery need one |
| Account enumeration | **As designed** | Handles are public; handle checks are rate-limited |
| Secrets out of the repository | **Done** | `scripts/secret-scan.py` (pre-commit hook in `.githooks/`, enable with `git config core.hooksPath .githooks`); `--all` over every tracked file finds none |
| Tenant tokens at rest | **Done** | AES-GCM with `TOKEN_KEY` (packages/payments tokenCipher, unit-tested against tampering) |
| Audit log of money status | **Done** | Every payment status change writes `audit_log` with the hub's evidence |
| Hub RPC on a private address | **Deployment** | True on the dev machine (127.0.0.1); must be kept on the server (HUMAN H-4) |

## 8. Hub RPC keys and the deployment (6 Dec 2026)

- **Finding.** The local and testnet hubs verify RPC tokens with the public key from Fiber's biscuit documentation, whose private half is published. Anyone who can reach such a hub's RPC can mint any token. It is safe on those hubs only because their RPC listens on 127.0.0.1. A deployment must never reuse it.
- **Fix.** `deploy/setup.sh` makes a fresh Ed25519 key pair for every deployment and mints the operator token with only the rights Tsunagu calls: read and write on channels, invoices, payments, the hosted LSP, peers and the watchtower; read on node info and the graph. It has no `dev`, `pprof`, node `write` (backup) or cross-chain rights. Checked on the live testnet hub with a token minted the same way: `node_info`, `lsp_get_status`, `list_channels`, `lsp_list_tenants` and `list_payments` answer; `sign_external_funding_tx`, `pprof`, `backup` and `get_cch_order` return Unauthorized, and a malformed token is refused.
- **Deployment.** The hub's RPC is reachable only inside the compose network; only its P2P port is published, and the app listens on 127.0.0.1 behind HTTPS. Secrets live in `deploy/.env` (mode 600, git-ignored), never in an image. The app refuses to start, and exits with code 1, if a required setting is missing.
- **Pocket code integrity.** The browser checks the pocket's JavaScript and WebAssembly against SHA-256 hashes pinned at build time before running them; a changed byte is refused (e2e/security.spec.ts). CI checks the pins match the built files.

## 9. Audit 06 follow-up (11 Dec 2026)

Every finding of audit 06 and of its follow-up, with its outcome and proof, is in `audit/FIX-security-2.md` (this pass) and `audit/FIX-backend-security.md` (the first pass). Decisions: ADR-121 to ADR-126 and ADR-210 to ADR-217. Still open, stated plainly:
- A crowd of throwaway accounts can use up the day's hub contributions (40 by default), leaving that day's new pockets unable to receive until the next day (ADR-121, ADR-217).
- A hub still started with CKB auto-accept on (the running dev and testnet hubs, ADR-156) funds every pocket outside these caps.
- The `elliptic` advisory (GHSA-848j-6mx2-7j84) has no patched release. It sits in `@joyid/ckb`, loaded only in the browser to connect a JoyID wallet (`lib/wallet.ts`, `lib/keepsake-client.ts`); JoyID signs in its own window, so no key Tsunagu holds passes through it. That the bundled code never calls elliptic's signing is NOT VERIFIED.
- This pass's changes ran end to end in the full regression after merging: `security-2.spec.ts` passed 5 of 5 on the dev chain (14 Dec).

