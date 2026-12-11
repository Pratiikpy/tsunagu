/**
 * The pocket runtime's types: the WASM bindings it drives, the host API it calls, and what it hands
 * back (balances, terms, outcomes). Split from runtime.ts to keep that file readable (audit 05,
 * P3-1); runtime.ts re-exports every name, so nothing that imports from it changes.
 */
import { sameScript, type AssetChoice, type PocketAsset, type Script } from "./assets.js";
import type { PocketChain } from "./network.js";
import type { SealedKit } from "./kit.js";
import type { ChannelView, DisplayedBalance } from "./rules.js";

/** The subset of the generated WASM bindings the runtime uses. */
export interface WasmWallet {
  tenantId(): string;
  tenantToken(): string | undefined;
  rootSecretHex(): string;
  sessionStateJson(): string;
  beginRegistration(lspNodeId: string, nowMs: number): string;
  finishRegistration(resultJson: string): void;
  /** True when the tenant token is missing, expired, or expires within `advanceMs`. */
  isTokenNearExpiry(nowMs: number, advanceMs: number): boolean;
  allocatePendingChannel(): Promise<string>;
  openTenantChannel(requestJson: string, networkJson: string): Promise<string>;
  openingExitVerified(channelId: string): Promise<string>;
  handleChannelStatus(channelId: string, statusJson: string, nowMs: number, autoConfirm: boolean): Promise<string>;
  authorizeInvoice(channelId: string, termsJson: string, preimage: string): Promise<unknown>;
  authorizeHoldInvoice(channelId: string, termsJson: string): Promise<unknown>;
  authorizePayment(channelId: string, termsJson: string): Promise<unknown>;
  authorizeFulfillment(channelId: string, paymentHash: string, preimage: string): Promise<unknown>;
  authorizeClose(channelId: string, localScriptJson: string, remoteScriptJson: string, localFeeRate: number, remoteFeeRate: number): Promise<string>;
  /** Any asset: `udtJson` is the token's type script, or "" for CKB; `cellDeps` as the hub prices the close. */
  authorizeCloseAsset(channelId: string, localScriptJson: string, remoteScriptJson: string, udtJson: string, cellDeps: number, localFeeRate: number, remoteFeeRate: number): Promise<string>;
  /** The lock of the pocket's plain-CKB fee reserve (JSON script). */
  reserveLockJson(): string;
  /** `{"outcome":"empty"}` or `{"outcome":"signed","transaction":…,"amount":…,"fee":…}`. */
  sweepReserve(destinationJson: string, sighashDepJson: string, feeRate: number): Promise<string>;
  authorizeCancellation(channelId: string, paymentHash: string): Promise<unknown>;
  authorizePreimageRelease(channelId: string, paymentHash: string, preimage: string, nowMs: number): Promise<string>;
  exportRecoveryKit(): Promise<string>;
  /**
   * Answer the hub's watchtower for a closed channel: sign the on-chain settlement paying this
   * pocket's share to `destinationJson` (its exit script). Needs the network's settlement contracts
   * configured first (`configureChain` / `configureDeployed`).
   */
  signWatchtower(channelId: string, statusJson: string, destinationJson: string, maxFee: number): Promise<string>;
}

/** The creator's pledge key (ADR-5), derived from the pocket's root secret inside WASM. */
export interface WasmPledgeKey {
  publicKey(): string;
  /** `{"outcome":"preimage","preimage":hex}` or `{"outcome":"blame","proof":…}`; throws if it cannot open. */
  open(pledgeJson: string, attestationJson: string): string;
  free(): void;
}

export interface WasmModule {
  CreatorPledgeKey: { fromRoot(rootHex: string): WasmPledgeKey };
  /** Fan side: a fresh secret, its sha256 hash, and the pledge that seals it (ADR-5). */
  fanCreatePledge(termsJson: string): string;
  /** Check the oracle's signature that an order filled (tsunagu_holds::verify_attestation). */
  verifyAttestation(oraclePubkeyHex: string, statementJson: string, attestationJson: string): boolean;
  /** Dev chain: pins the channel contracts from genesis, checked against the app's copies. */
  configureChain?(auth: Uint8Array, fundingLock: Uint8Array, commitmentLock: Uint8Array): Promise<unknown>;
  /** Testnet and mainnet: pins the deployed contract cells, each verified live on chain. */
  configureDeployed?(fundingDepsJson: string, settlementDepsJson: string): Promise<unknown>;
  /** Pins each token's contract cells (token channels only). */
  configureAssets?(assetsJson: string): Promise<unknown>;
  TsunaguWallet: {
    createDurable(): Promise<WasmWallet>;
    openDurable(rootHex: string, sessionStateJson: string): Promise<WasmWallet>;
    openingNetworkJson(fundingLock: Uint8Array, commitmentLock: Uint8Array, udt: boolean, epochDurationMs: number, minimumShutdownFee: number): string;
    paymentHash(preimage: string): string;
  };
}

/** Server routes the pocket needs. All money statuses still come from the hub. */
export interface PocketApi {
  tenant(method: string, params: unknown[], token: string): Promise<unknown>;
  ckb(method: string, params: unknown[]): Promise<unknown>;
  /** Registers the tenant and binds it to the signed-in user. */
  register(request: unknown): Promise<unknown>;
  /**
   * Renews the tenant token of this user's existing pocket with a fresh RootSigner proof
   * (`lsp_register_tenant` refreshes a known tenant, fiber-lib rpc/lsp.rs). Optional: without it a
   * pocket's token lapses after the hub's `token_ttl_secs`.
   */
  renewToken?(request: unknown): Promise<unknown>;
  saveKit(sealed: SealedKit): Promise<void>;
  contracts(): Promise<{ fundingLock: Uint8Array; commitmentLock: Uint8Array; auth?: Uint8Array }>;
  /**
   * Upload fresh pool hashes (never the secrets). `algorithm` is how each hash was made from its
   * secret: `ckb_hash` (the default) for Fiber payments, `sha256` for Lightning payments (PLAN 10.1).
   */
  uploadHashes(hashes: string[], algorithm?: PoolAlgorithm): Promise<void>;
  /** How many published hashes of `algorithm` no request has used yet, as the server counts them. */
  unusedHashes(algorithm?: PoolAlgorithm): Promise<number>;
  /**
   * Send a fully signed transaction to the chain (the fee reserve's return). Optional: without it
   * the reserve stays where it is, safe, until a version of the app that has it.
   */
  sendTransaction?(tx: unknown): Promise<string>;
  /**
   * The hub's own state for one of this pocket's channels. A pocket whose hub runtime slept while
   * the hub closed the channel still sees it open in its own view for a long time; the hub's
   * record says the truth (QA, 9 Dec). Optional: without it only the pocket's own view is used.
   */
  hubChannelState?(channelId: string): Promise<string | null>;
  /**
   * The server's record of a request made for this pocket: on one of its pool hashes (an instant
   * sale), or on a fan's hash for a group-order hold, with the time the hold may last until.
   */
  requestTerms(paymentHash: string): Promise<RequestTerms | null>;
}

/** How a pool hash is made from its secret: blake2b (`ckb_hash`) for Fiber, sha256 for Lightning. */
export type PoolAlgorithm = "ckb_hash" | "sha256";

export interface RequestTerms {
  amount: string;
  /**
   * The token the request is in (its type script); absent or null for CKB. A payment arriving in
   * another asset than the request names is refused, so a token request must carry its script.
   */
  udtTypeScript?: Script | null;
  kind?: "instant" | "hold";
  hashAlgorithm?: "ckb_hash" | "sha256";
  /** For holds: the order's deadline (ms). The pocket accepts locks up to the deadline plus grace. */
  deadlineMs?: number;
}

/** One held payment to settle once the oracle has signed that its order filled. */
export interface HeldPledge { paymentHash: string; pledge: unknown }
export type SettleOutcome =
  | { paymentHash: string; outcome: "settled" }
  | { paymentHash: string; outcome: "blame"; proof: unknown }
  | { paymentHash: string; outcome: "failed"; error: string };

/** Signs the external funding transaction: the user's CKB wallet, or the dev-chain fixture. */
export type FundingSigner = (unsignedFundingTx: unknown) => Promise<unknown>;
/**
 * Sends `shannons` of plain CKB from the user's wallet to the pocket's fee reserve `lock` and
 * resolves once the transaction is sent (the pocket then waits until the chain shows it).
 */
export type ReserveFunder = (lock: Script, shannons: bigint) => Promise<unknown>;

/** One channel's balance, in its own asset's units (shannons for CKB, token units for a token). */
export interface AssetBalance {
  readonly asset: AssetChoice;
  readonly channelId: string;
  readonly balance: DisplayedBalance;
  /** Closed or closing: no longer usable to pay or receive. */
  readonly closed: boolean;
  /** Open and confirmed (ChannelReady): it can pay and receive now. False while it is still opening. */
  readonly ready: boolean;
}

/** A token channel's balance, with the CKB its cell keeps locked (comes back on close), in shannons. */
export interface TokenBalance extends AssetBalance {
  readonly asset: PocketAsset;
  readonly ckbLocked: bigint;
}

export interface PocketBalances {
  readonly ckb: AssetBalance | null;
  /** Every token channel the pocket holds (RUSD, wBTC), in the order they were opened. */
  readonly tokens: readonly TokenBalance[];
  /** The first token channel (kept for callers that know one token): `tokens[0]`. */
  readonly token: AssetBalance | null;
  /** CKB the open token channels keep locked in their cells (comes back on close), in shannons. */
  readonly tokenChannelCkbLocked: bigint;
  /** Plain CKB in the pocket's fee reserve, in shannons. */
  readonly feeReserve: bigint;
}

/** The balance of one token in `balances`, or null when the pocket holds no channel in it. */
export function tokenBalanceOf(balances: PocketBalances | null | undefined, asset: PocketAsset | Script | null | undefined): TokenBalance | null {
  if (!balances || !asset) return null;
  const script = "typeScript" in asset ? asset.typeScript : asset;
  return balances.tokens.find((t) => sameScript(t.asset.typeScript, script)) ?? null;
}

/** A channel as the hub lists it. */
export type HubChannel = ChannelView & { channel_id: string; state?: { state_name?: string } };

export interface PocketConfig {
  readonly lspNodeId: string;
  readonly platformFeeBasisPoints: number;
  /**
   * Which chain the hub runs on; decides the channel scripts, the invoice currency and the epoch
   * length the pocket trusts (network.ts). Absent means the dev chain.
   */
  readonly chain?: PocketChain;
  /** Key from the passkey PRF (kit.ts). Without it no signature is ever sent. */
  readonly kitKey: CryptoKey;
  /**
   * The token Lightning payments arrive in (wBTC), when Lightning is on here. While the pocket holds
   * a channel in it, it keeps a pool of sha256 hashes for Lightning checkouts (PLAN 10.1).
   */
  readonly lightningAsset?: Script | null;
}

export type PayOutcome = "Success" | "Failed" | "Pending";
