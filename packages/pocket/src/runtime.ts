/**
 * The pocket runtime: drives the WASM signer for one user's pocket, in the browser (IndexedDB)
 * or the helper (any SignerStore host). Every rule here comes from a recorded test:
 * - every send routes through the hub as a trampoline and caps its fee explicitly (T-9, T-15);
 * - every send states its lock time (T-7);
 * - a fresh recovery kit is saved before any signature leaves the device (T-17, ADR-14);
 * - when the hub resolves a TLC, the pocket approves the fulfillment or the refund (T-1, T-16);
 * - an incoming payment nobody authorized is accepted by hash and refunded (T-12, LLD §6.3a).
 */
import { takeOpeningContext } from "./host.js";
import { isToken, sameScript, sighashDep, TOKEN_FEE_RESERVE_SHANNONS, tokenChannelCkbReserve, trustedAssetsJson, type AssetChoice, type PocketAsset, type Script } from "./assets.js";
import { closingTransaction, lockTimes, MIN_POCKET_FUNDING_SHANNONS, platformFee, pocketFundingRefusal, settlementOf } from "@tsunagu/core";
import { deployedDeps, networkProfile, type PocketChain } from "./network.js";
import { closureStage, safetyWaitEndsAt, type ChannelClosure } from "./closure.js";
import { ccc } from "@ckb-ccc/core";
import { sealKit, type KitVersionAhead, type SealedKit } from "./kit.js";
import { channelReserve, decideRemoval, displayedBalance, movingPayments, onSignerRefusal, SETTLED_INBOUND, type ChannelView, type DisplayedBalance, type PendingTlcView } from "./rules.js";
import type { SignerStore } from "./idb-store.js";
export type { ChannelClosure, ClosureStage } from "./closure.js";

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

interface TokenChannelRecord { channelId: string; asset: PocketAsset; ckbLocked: string }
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
const SETTLE_BASE_MS = 120_000;
const SETTLE_PER_HOLD_MS = 20_000;
/**
 * Unused payment hashes kept on the server per pocket. Each payment to this pocket uses one; the
 * serving loop tops the pool up every POOL_CHECK_MS (3 s), so a burst of up to
 * POOL_TARGET payments at once finds a hash for every payer. The server takes at most 50 per upload.
 */
export const POOL_TARGET = 40;
/**
 * Unused sha256 hashes kept for Lightning payments (PLAN 10.1). Each Lightning checkout holds one
 * until it is paid or expires (an hour by default), so this is how many fans can be paying with
 * Lightning at once while the creator is away.
 */
export const LIGHTNING_POOL_TARGET = 12;

/** Fiber's channel scripts on the CKB testnet and its epoch length, kept for callers (network.ts). */
const TESTNET_DEPLOYMENT = networkProfile("testnet").deployment as NonNullable<ReturnType<typeof networkProfile>["deployment"]>;
export const FIBER_TESTNET = {
  fundingLock: TESTNET_DEPLOYMENT.fundingLock,
  commitmentLock: TESTNET_DEPLOYMENT.commitmentLock,
  epochDurationMs: networkProfile("testnet").epochDurationMs,
} as const;
/** Protocol reserve added to the settlement capacity on close, in shannons (1 CKB). */
const MINIMUM_SHUTDOWN_FEE = 100_000_000;
const POOL_UPLOAD_MAX = 50;
const POOL_CHECK_MS = 3000;
/** How long `pay` waits for the payee before reporting the payment as still on its way. */
export const PAY_WAIT_MS = 45_000;
/** How often `follow` asks whether the server reads a payment as waiting for an away payee. */
const WAITING_ASK_MS = 2_000;

/** Renew the tenant token once it is within this of expiring (the hub issues 30-day tokens). */
export const TOKEN_RENEW_AHEAD_MS = 7 * 86_400_000;
/** How often the serving loop looks at the token's expiry and at closing channels. */
const UPKEEP_MS = 15_000;
/** The settlement fee the pocket pays at most when its money returns from a closed channel (0.002 CKB). */
export const SETTLEMENT_MAX_FEE = 200_000;
/** The commitment delay every pocket channel opens with: one epoch (`commitment_delay_epoch` 0x10000000001). */
export const COMMITMENT_DELAY_EPOCHS = 1;

/**
 * The hub refused this pocket's tenant token (expired or revoked). The app's client raises it for
 * an HTTP 401 from the tenant proxy; the pocket then renews its token once and asks again.
 */
export class TenantTokenExpired extends Error {
  constructor(message = "This pocket's sign-in to the network has expired") {
    super(message);
    this.name = "TenantTokenExpired";
  }
}
const isTokenExpired = (e: unknown) => e instanceof Error && e.name === "TenantTokenExpired";

/** Shannons per 1000 bytes for this side's share of the closing transaction's fee. */
export const TAKE_OUT_FEE_RATE = 1000;

/** Money is still moving through the pocket (a payment or a hold), so it cannot close yet. */
export class TakeOutBlocked extends Error {
  constructor() {
    super("Some money is still on its way or held. Taking money out opens once that finishes.");
    this.name = "TakeOutBlocked";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How often an idle receiving pocket asks the hub for signing work, and how often while busy. */
/** The smallest opening the hub accepts (defined with its reasons in @tsunagu/core). */
export { MIN_POCKET_FUNDING_SHANNONS };
/** Fiber's funding lock and its auth contract: the deps a close pays for before the token's own. */
const FUNDING_LOCK_DEPS = 2;
/** Token amounts travel to the signer as JSON numbers, so they must stay exact in a double. */
function exactAmount(amount: bigint): number {
  if (amount < 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("That amount is too large for this pocket to authorize exactly");
  return Number(amount);
}
export const SERVE_IDLE_POLL_MS = 1500;
export const SERVE_ACTIVE_POLL_MS = 120;
export const SERVE_ACTIVE_WINDOW_MS = 4000;
const hex = (n: bigint) => `0x${n.toString(16)}`;
const randomSecret = () => `0x${[...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

export class Pocket {
  private kitVersion = 0;
  /** The WASM wallet allows one call at a time: every call goes through this queue. */
  private queue: Promise<unknown> = Promise.resolve();
  private tokenCache: string | undefined;
  private tenantIdCache = "";
  /** Secrets for requests this pocket made or pooled; they never leave the device. */
  private readonly preimages = new Map<string, string>();
  /** Secrets of fans' held payments, opened from their pledges to settle a filled order (never persisted). */
  private readonly holdSecrets = new Map<string, string>();
  /** Pool hashes authorized for an arriving payment, waiting to be collected. */
  private readonly toCollect = new Set<string>();
  /** The channel each payment this pocket authorized travels in (CKB or the token channel). */
  private readonly hashChannel = new Map<string, string>();
  /**
   * The pocket's channels in tokens, beside its CKB channel: at most one per token (RUSD from PLAN
   * Phase 9, wBTC for Lightning payments from PLAN 10.1), in the order they were opened.
   */
  private tokenChannels: TokenChannelRecord[] = [];

  private call<T>(fn: (w: WasmWallet) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(() => fn(this.wallet));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private constructor(
    private readonly wasm: WasmModule,
    private readonly wallet: WasmWallet,
    private readonly api: PocketApi,
    private readonly meta: Pick<SignerStore, "get" | "put">,
    private readonly config: PocketConfig,
    /** The CKB channel. */
    public channelId: string | null,
  ) {}

  /** A new pocket: fresh keys in the durable store, registered with the hub for this user. */
  static async create(wasm: WasmModule, api: PocketApi, meta: Pick<SignerStore, "get" | "put">, config: PocketConfig): Promise<Pocket> {
    const wallet = await wasm.TsunaguWallet.createDurable();
    const result = await api.register(JSON.parse(wallet.beginRegistration(config.lspNodeId, Date.now())));
    wallet.finishRegistration(JSON.stringify(result));
    const pocket = new Pocket(wasm, wallet, api, meta, config, null);
    pocket.tokenCache = wallet.tenantToken();
    pocket.tenantIdCache = wallet.tenantId();
    await pocket.persist();
    return pocket;
  }

  /** Reopen after a reload or a restart (T-3). */
  static async open(wasm: WasmModule, api: PocketApi, meta: Pick<SignerStore, "get" | "put">, config: PocketConfig): Promise<Pocket | null> {
    const [root, state, channel, tokens, legacyToken] = await Promise.all([meta.get(utf8("root")), meta.get(utf8("state")), meta.get(utf8("channel")), meta.get(utf8("token_channels")), meta.get(utf8("token_channel"))]);
    if (!root || !state) return null;
    const wallet = await wasm.TsunaguWallet.openDurable(fromUtf8(root), fromUtf8(state));
    const pocket = new Pocket(wasm, wallet, api, meta, config, channel ? fromUtf8(channel) : null);
    pocket.tokenCache = wallet.tenantToken();
    pocket.tenantIdCache = wallet.tenantId();
    // One record per token; a pocket saved before it could hold two kept its one token channel alone.
    pocket.tokenChannels = tokens ? (JSON.parse(fromUtf8(tokens)) as TokenChannelRecord[]) : legacyToken ? [JSON.parse(fromUtf8(legacyToken)) as TokenChannelRecord] : [];
    const kitVersion = await meta.get(utf8("kit_version"));
    if (kitVersion) pocket.kitVersion = Number(fromUtf8(kitVersion));
    const pool = await meta.get(utf8("pool"));
    for (const [hash, secret] of Object.entries(pool ? (JSON.parse(fromUtf8(pool)) as Record<string, string>) : {})) pocket.preimages.set(hash, secret);
    return pocket;
  }

  get tenantId(): string {
    return this.tenantIdCache;
  }

  /** The first token channel's id, or null before one is opened. */
  get tokenChannelId(): string | null {
    return this.tokenChannels[0]?.channelId ?? null;
  }

  /** The first token the pocket holds a channel in, or null. */
  get tokenAsset(): PocketAsset | null {
    return this.tokenChannels[0]?.asset ?? null;
  }

  /** Every token the pocket holds a channel in (being opened, ready, or closed and not replaced). */
  get tokenAssets(): PocketAsset[] {
    return this.tokenChannels.map((t) => t.asset);
  }

  private tokenRecord(asset: PocketAsset | Script): TokenChannelRecord | null {
    const script = "typeScript" in asset ? asset.typeScript : asset;
    return this.tokenChannels.find((t) => sameScript(t.asset.typeScript, script)) ?? null;
  }

  /** The pocket's channel in this token, or null when it has none. */
  tokenChannelIdOf(asset: PocketAsset | Script): string | null {
    return this.tokenRecord(asset)?.channelId ?? null;
  }

  /** The token as this pocket opened it (its contract deps included), or null when it holds none. */
  heldAsset(asset: PocketAsset | Script): PocketAsset | null {
    return this.tokenRecord(asset)?.asset ?? null;
  }

  private token(): string {
    if (!this.tokenCache) throw new Error("This pocket is not registered with the hub yet");
    return this.tokenCache;
  }

  /** A tenant call with this pocket's token; a refused token is renewed once and the call repeated. */
  private async hub(method: string, params: unknown[]): Promise<unknown> {
    try {
      return await this.api.tenant(method, params, this.token());
    } catch (e) {
      if (!isTokenExpired(e) || !this.api.renewToken) throw e;
      await this.renewToken();
      return this.api.tenant(method, params, this.token());
    }
  }

  private renewing: Promise<void> | null = null;

  /**
   * Renew the tenant token with a fresh RootSigner proof: the hub refreshes the same tenant and
   * keeps every channel and key (fiber-lib lsp/service.rs, `refresh_authenticated`). Single-flight.
   */
  async renewToken(): Promise<void> {
    if (!this.api.renewToken) throw new Error("This app version can't renew the pocket's sign-in");
    const renew = this.api.renewToken.bind(this.api);
    this.renewing ??= (async () => {
      const result = await renew(JSON.parse(this.wallet.beginRegistration(this.config.lspNodeId, Date.now())));
      this.wallet.finishRegistration(JSON.stringify(result));
      this.tokenCache = this.wallet.tenantToken();
      await this.persist();
    })().finally(() => { this.renewing = null; });
    return this.renewing;
  }

  /** Renew the token when it expires within `aheadMs` (or already has). True when it was renewed. */
  async renewTokenIfDue(nowMs = Date.now(), aheadMs = TOKEN_RENEW_AHEAD_MS): Promise<boolean> {
    if (!this.api.renewToken || !this.wallet.isTokenNearExpiry(nowMs, aheadMs)) return false;
    await this.renewToken();
    return true;
  }

  /** Every channel this pocket has had, with its asset (null = CKB), oldest first. */
  private async history(): Promise<Array<{ channelId: string; asset: PocketAsset | null }>> {
    const raw = await this.meta.get(utf8("channel_history"));
    const saved = raw ? (JSON.parse(fromUtf8(raw)) as Array<{ channelId: string; asset: PocketAsset | null }>) : [];
    const known = new Set(saved.map((h) => h.channelId));
    const current = [
      ...(this.channelId ? [{ channelId: this.channelId, asset: null }] : []),
      ...this.tokenChannels.map((t) => ({ channelId: t.channelId, asset: t.asset })),
    ].filter((c) => !known.has(c.channelId));
    return [...saved, ...current];
  }

  private async remember(channelId: string, asset: PocketAsset | null): Promise<void> {
    const all = await this.history();
    if (!all.some((h) => h.channelId === channelId)) all.push({ channelId, asset });
    await this.meta.put(utf8("channel_history"), utf8(JSON.stringify(all)));
  }

  /** Where a channel's money goes on close: the exit recorded when it opened. */
  private async exitOf(channelId: string, asset: PocketAsset | null): Promise<Script | null> {
    let raw: string | null;
    if (asset) raw = await this.tokenExitRaw(channelId);
    else {
      const own = await this.meta.get(utf8(`exit:${channelId}`));
      const latest = own ? null : await this.meta.get(utf8("exit"));
      const text = own ? fromUtf8(own) : latest ? fromUtf8(latest) : null;
      raw = text && (JSON.parse(text) as { channelId?: string }).channelId === channelId ? text : null;
    }
    return raw ? (JSON.parse(raw) as { local: Script }).local : null;
  }

  private async persist(): Promise<void> {
    const [root, state] = await this.call((w) => [w.rootSecretHex(), w.sessionStateJson()] as const);
    await this.meta.put(utf8("root"), utf8(root));
    await this.meta.put(utf8("state"), utf8(state));
    if (this.channelId) await this.meta.put(utf8("channel"), utf8(this.channelId));
    if (this.tokenChannels.length) await this.meta.put(utf8("token_channels"), utf8(JSON.stringify(this.tokenChannels)));
    await this.meta.put(utf8("pool"), utf8(JSON.stringify(Object.fromEntries(this.preimages))));
  }

  /** The channel for `asset`: the CKB channel by default. Throws when there is none. */
  private channelFor(asset: AssetChoice = "ckb"): string {
    if (!isToken(asset)) return this.requireChannel();
    const t = this.tokenRecord(asset);
    if (!t) throw new Error(`This pocket has no ${asset.name} yet`);
    return t.channelId;
  }

  /** Every channel this pocket signs for. */
  private channelIds(): string[] {
    return [this.channelId, ...this.tokenChannels.map((t) => t.channelId)].filter((c): c is string => !!c);
  }

  /** The asset a channel holds: its token's type script, or null for the CKB channel. */
  private channelAsset(channelId: string): Script | null {
    return this.tokenChannels.find((t) => t.channelId === channelId)?.asset.typeScript ?? null;
  }

  /**
   * The secret behind one of this pocket's own pooled hashes, so the creator's page can seal an
   * unlock's content key to it (LLD §6.5). It never leaves this device in the clear.
   */
  secretForPooledHash(paymentHash: string): string | null {
    return this.preimages.get(paymentHash) ?? null;
  }

  /**
   * What the hub records for a payment this pocket made: its status, "none" when the hub holds no
   * payment of that hash (it was never started), or null when the hub couldn't be asked.
   */
  async paymentRecord(paymentHash: string): Promise<PayOutcome | "Created" | "none" | null> {
    try {
      const p = (await this.hub("get_payment", [{ payment_hash: paymentHash }])) as { status?: string };
      if (p?.status === "Success" || p?.status === "Failed") return p.status;
      return p?.status === "Created" ? "Created" : "Pending";
    } catch (e) {
      // Fiber answers "Payment session not found" for a hash it never sent (fiber-lib network.rs).
      return /session not found/i.test(String(e)) ? "none" : null;
    }
  }

  /** A payment this pocket made, once it succeeded: its secret, which opens what was bought. */
  async paymentSecret(paymentHash: string): Promise<string | null> {
    const p = (await this.hub("get_payment", [{ payment_hash: paymentHash }]).catch(() => null)) as { status?: string; payment_preimage?: string } | null;
    return p?.status === "Success" && p.payment_preimage ? p.payment_preimage : null;
  }

  /**
   * Keep at least `target` unused hashes on the server, so fans can pay while we are away and a
   * burst of payments doesn't run the pool dry. Counted by the server: a hash a request has used
   * stays in our secrets until its payment is collected, so a local count would overstate the pool.
   */
  async fillHashPool(target = POOL_TARGET): Promise<number> {
    const unused = await this.api.unusedHashes();
    const fresh: string[] = [];
    while (unused + fresh.length < target && fresh.length < POOL_UPLOAD_MAX) {
      const secret = randomSecret();
      const hash = this.wasm.TsunaguWallet.paymentHash(secret);
      this.preimages.set(hash, secret);
      fresh.push(hash);
    }
    if (fresh.length) {
      await this.persist(); // secrets are stored before their hashes are published
      await this.api.uploadHashes(fresh);
    }
    const lightning = await this.fillLightningPool();
    return fresh.length + lightning;
  }

  /**
   * Keep sha256 hashes for Lightning checkouts while the pocket holds a channel in the Lightning
   * token (PLAN 10.1). The CCH and LND only know sha256, so these secrets hash with SHA-256; they
   * live with the others and never leave the device. Returns how many were added.
   */
  async fillLightningPool(target = LIGHTNING_POOL_TARGET): Promise<number> {
    const asset = this.config.lightningAsset;
    if (!asset || !this.tokenRecord(asset)) return 0;
    const unused = await this.api.unusedHashes("sha256");
    const fresh: string[] = [];
    while (unused + fresh.length < target && fresh.length < POOL_UPLOAD_MAX) {
      const secret = randomSecret();
      const hash = await sha256Hex(secret);
      this.preimages.set(hash, secret);
      fresh.push(hash);
    }
    if (fresh.length) {
      await this.persist();
      await this.api.uploadHashes(fresh, "sha256");
    }
    return fresh.length;
  }

  /** Write-ahead backup: the server holds a kit that covers every signature we send (ADR-14). */
  private async saveKit(): Promise<void> {
    // The version only ever grows, across reloads too: the server refuses an older kit.
    this.kitVersion += 1;
    await this.meta.put(utf8("kit_version"), utf8(String(this.kitVersion)));
    // The kit carries where the money goes (each channel's exit script, and its asset), so a new
    // phone holding only the passkey can settle to the user's own address (kit payload v3; see
    // recovery.ts). `exit` stays the CKB channel's, as in v2.
    const exitRaw = await this.meta.get(utf8("exit"));
    const exit = exitRaw ? (JSON.parse(fromUtf8(exitRaw)) as { channelId: string }) : null;
    const tokenExits = [];
    for (const t of this.tokenChannels) {
      const raw = await this.tokenExitRaw(t.channelId);
      if (raw) tokenExits.push({ ...(JSON.parse(raw) as { channelId: string }), asset: t.asset });
    }
    const kit = await this.call((w) => w.exportRecoveryKit());
    const payload = JSON.stringify({ v: 3, kit, exit, exits: [exit, ...tokenExits].filter((e) => !!e) });
    try {
      await this.api.saveKit(await sealKit(payload, this.config.kitKey, this.kitVersion));
    } catch (e) {
      // Failed saves each moved the counter on; once it runs too far ahead of the server's kit, the
      // server says which version it holds, and this kit is saved as the next one (follow-up N12).
      if (!(e instanceof Error) || e.name !== "KitVersionAhead") throw e;
      const stored = (e as KitVersionAhead).stored;
      if (!Number.isSafeInteger(stored) || stored < 0 || stored + 1 >= this.kitVersion) throw e;
      this.kitVersion = stored + 1;
      await this.meta.put(utf8("kit_version"), utf8(String(this.kitVersion)));
      await this.api.saveKit(await sealKit(payload, this.config.kitKey, this.kitVersion));
    }
  }

  /**
   * One signing round over every channel; true when a signature was sent. Single-flight: the serve
   * loop and any foreground action (a payment, a settlement, a cancellation) may call this at the
   * same time, and must share one round rather than read the same signing status and answer it twice.
   */
  async pump(): Promise<boolean> {
    this.pumping ??= this.pumpAll().finally(() => { this.pumping = null; });
    return this.pumping;
  }

  private pumping: Promise<boolean> | null = null;
  private lastTrace = "";

  private async pumpAll(): Promise<boolean> {
    const ids = this.channelIds();
    if (!ids.length) throw new Error("This pocket has no channel yet");
    // A channel just asked for (a token channel being opened) isn't known to the hub for its first
    // moments, and asking its signing status then fails on every round (QA area I F10: 37 console
    // errors while Lightning turned on). Ask about such a channel only once the hub lists it.
    const unknown = ids.filter((id) => !this.knownChannels.has(id));
    if (unknown.length) {
      const listed = await this.hubChannelIds().catch(() => null);
      for (const id of unknown) if (listed === null || listed.has(id)) this.knownChannels.add(id);
    }
    let sent = false;
    for (const id of ids) {
      if (!this.knownChannels.has(id)) continue;
      try {
        sent = (await this.pumpOnce(id)) || sent;
      } catch (e) {
        // An opening the hub aborted (ADR-27) leaves its list for good: stop asking about it, so a
        // retried opening doesn't trail a "channel not found" refusal every round.
        if (/channel .* not found/i.test(String(e))) { this.knownChannels.delete(id); continue; }
        throw e;
      }
    }
    return sent;
  }

  /** Channels the hub has seen for this pocket; signing status is asked only for these. */
  private knownChannels = new Set<string>();

  private async hubChannelIds(): Promise<Set<string>> {
    const r = (await this.hub("list_channels", [{}])) as { channels?: Array<{ channel_id?: string }> };
    return new Set((r.channels ?? []).map((c) => c.channel_id).filter((c): c is string => typeof c === "string"));
  }

  /** Debug-level record of what the signer decided, written only when it changes (hidden in normal consoles). */
  private trace(channelId: string, kind: string, detail: string): void {
    const line = `${channelId.slice(0, 10)} ${kind} ${detail}`.slice(0, 400);
    if (line === this.lastTrace) return;
    this.lastTrace = line;
    // eslint-disable-next-line no-console -- debug level: hidden in normal consoles, kept for support
    console.debug(`[pocket] ${line}`);
  }

  private async pumpOnce(channelId: string): Promise<boolean> {
    const res = (await this.hub("get_channel_signing_status", [{ channel_id: channelId }])) as { status: unknown };
    let outcome: { outcome: string; method?: string; params?: unknown };
    try {
      outcome = JSON.parse(await this.call((w) => w.handleChannelStatus(channelId, JSON.stringify(res.status), Date.now(), true)));
    } catch (e) {
      this.trace(channelId, "refused", String(e));
      await this.resolveRefusal(channelId, String(e));
      return false;
    }
    this.trace(channelId, outcome.outcome, outcome.method ?? "");
    if (outcome.outcome === "submit" && outcome.method) {
      await this.saveKit();
      await this.hub(outcome.method, [outcome.params]);
      await this.persist();
      return true;
    }
    if (outcome.outcome === "denied") throw new Error("The pocket's signing policy refused this request");
    return false;
  }

  /** Does the server's record name the same asset as the channel the payment arrived in? */
  private sameAsset(terms: RequestTerms, channelId: string): boolean {
    return sameScript(terms.udtTypeScript ?? null, this.channelAsset(channelId));
  }

  private async resolveRefusal(channelId: string, message: string): Promise<void> {
    const channel = await this.channelById(channelId);
    const pending = channel?.pending_tlcs ?? [];
    const action = onSignerRefusal(message);
    if (action.kind === "resolve_removals") {
      // Decide only the TLCs this commitment removes, each by what its balances show.
      for (const removal of action.removals) {
        const tlc = pending.find((t) => t.payment_hash === removal.paymentHash);
        if (tlc && !tlc.status.Outbound) continue; // our own incoming payments are decided when we collect or refund them
        const preimage = removal.outcome === "refunded" ? null
          : ((await this.hub("get_payment", [{ payment_hash: removal.paymentHash }]).catch(() => null)) as { payment_preimage?: string } | null)?.payment_preimage ?? null;
        const decision = decideRemoval(removal, preimage);
        if (decision === "approve_fulfillment" && preimage) {
          await this.call((w) => w.authorizeFulfillment(channelId, removal.paymentHash, preimage));
        } else if (decision === "approve_refund") {
          await this.call((w) => w.authorizeCancellation(channelId, removal.paymentHash))
            .catch((e: unknown) => this.trace(channelId, "refund-refused", String(e)));
        }
      }
      return;
    }
    if (action.kind === "record_proven_payouts") {
      for (const tlc of pending.filter((t) => t.status.Outbound)) {
        const preimage = ((await this.hub("get_payment", [{ payment_hash: tlc.payment_hash }]).catch(() => null)) as { payment_preimage?: string } | null)?.payment_preimage;
        if (preimage) {
          await this.call((w) => w.authorizeFulfillment(channelId, tlc.payment_hash, preimage))
            .catch((e: unknown) => this.trace(channelId, "payout-refused", String(e)));
        }
      }
      return;
    }
    if (action.kind === "refuse_unauthorized_incoming") {
      // Only a payment still being announced can lack an authorization: one already committed, or
      // removed, was authorized when it arrived, perhaps in a session whose in-memory records are
      // gone. Each is decided on its own, so one that can't be decided now never keeps the others
      // out. (Before, every incoming payment was authorized again with fresh times; the signer
      // refuses to replace terms, and that refusal ended the round before the new payment was
      // authorized. After one refunded hold, or one taken before a reload, nothing arriving was
      // ever accepted again, and confirming or closing an order failed. QA area D, D-1.)
      for (const tlc of pending.filter((t) => t.status.Inbound !== undefined && !SETTLED_INBOUND.has(t.status.Inbound))) {
        try {
          await this.authorizeArriving(channelId, tlc);
        } catch (e) {
          // "cannot be replaced": already authorized with the terms it arrived under; those stand.
          if (!String(e).includes("cannot be replaced")) this.trace(channelId, "authorize-refused", `${tlc.payment_hash.slice(0, 12)} ${String(e)}`);
        }
      }
    } else if (action.kind === "stop") {
      throw new Error(action.reason);
    }
  }

  /**
   * Authorize one payment the hub is announcing to this pocket, by what the server recorded for its
   * hash: a sale on one of this pocket's pooled hashes is accepted to be collected, a group-order
   * hold on the fan's hash is accepted to be held, and anything else is accepted only to be refunded
   * (T-12). If the server can't be asked right now, nothing is decided and the next round asks again.
   */
  private async authorizeArriving(channelId: string, tlc: PendingTlcView): Promise<void> {
    const hash = tlc.payment_hash;
    if (this.held.has(hash) || this.toCollect.has(hash) || this.refuseAfterCommit.has(hash)) return;
    let terms: RequestTerms | null;
    try {
      terms = await this.api.requestTerms(hash);
    } catch {
      return;
    }
    const now = Date.now();
    const matches = !!terms && BigInt(terms.amount) === BigInt(tlc.amount) && this.sameAsset(terms, channelId);
    const pooled = this.preimages.get(hash);
    if (pooled && matches && terms?.kind !== "hold") {
      await this.call((w) => w.authorizeInvoice(channelId, JSON.stringify({
        payment_hash: hash, hash_algorithm: terms?.hashAlgorithm ?? "ckb_hash", inbound: true, amount: exactAmount(BigInt(tlc.amount)),
        expires_at_ms: now + 600_000, min_tlc_expiry_delta_ms: 3_600_000, max_tlc_expiry_ms: lockTimes({ kind: "instant", nowMs: now }).payeeMaxTlcExpiryMs,
      }), pooled));
      this.toCollect.add(hash);
      this.hashChannel.set(hash, channelId);
      return;
    }
    const deadlineMs = terms?.kind === "hold" ? terms.deadlineMs : undefined;
    if (matches && deadlineMs) {
      // A group-order hold on the fan's own hash: keep it, exactly as the server recorded it.
      await this.call((w) => w.authorizeHoldInvoice(channelId, JSON.stringify({
        payment_hash: hash, hash_algorithm: terms?.hashAlgorithm ?? "sha256", inbound: true, amount: exactAmount(BigInt(tlc.amount)),
        expires_at_ms: now + 600_000, min_tlc_expiry_delta_ms: 1, max_tlc_expiry_ms: lockTimes({ kind: "hold", nowMs: now, deadlineMs }).payeeMaxTlcExpiryMs,
      })));
      this.held.add(hash);
      this.hashChannel.set(hash, channelId);
      return;
    }
    await this.call((w) => w.authorizeHoldInvoice(channelId, JSON.stringify({
      payment_hash: hash, hash_algorithm: "ckb_hash", inbound: true, amount: exactAmount(BigInt(tlc.amount)),
      expires_at_ms: now + 600_000, min_tlc_expiry_delta_ms: 1, max_tlc_expiry_ms: now + 15 * 86_400_000,
    })));
    this.refuseAfterCommit.add(hash);
    this.hashChannel.set(hash, channelId);
  }

  private readonly refuseAfterCommit = new Set<string>();
  /** Group-order holds this pocket accepted; they wait until settled or cancelled. */
  private readonly held = new Set<string>();

  /**
   * The channel a payment travels in: where this pocket authorized it, else whichever channel
   * carries it now (after a reload the in-memory record is gone), else the CKB channel.
   */
  private async channelOfHash(paymentHash: string): Promise<string> {
    const known = this.hashChannel.get(paymentHash);
    if (known) return known;
    if (this.tokenChannels.length) {
      const ids = this.channelIds();
      const carrying = (await this.listChannels()).find((c) => ids.includes(c.channel_id) && c.pending_tlcs?.some((t) => t.payment_hash === paymentHash));
      if (carrying) return carrying.channel_id;
    }
    return this.requireChannel();
  }

  /** After an unauthorized incoming TLC is committed, refund it (order matters: T-12). */
  private async refundRefused(): Promise<void> {
    for (const hash of [...this.refuseAfterCommit]) {
      const inv = (await this.hub("get_invoice", [{ payment_hash: hash }]).catch(() => null)) as { status?: string } | null;
      if (inv?.status === "Received") {
        this.refuseAfterCommit.delete(hash);
        const channelId = await this.channelOfHash(hash);
        await this.call((w) => w.authorizeCancellation(channelId, hash));
        await this.hub("cancel_invoice", [{ payment_hash: hash }]);
      }
    }
  }

  /** Release the secret for authorized pool payments that have arrived (instant sales). */
  private async collectArrived(): Promise<void> {
    for (const hash of [...this.toCollect]) {
      const inv = (await this.hub("get_invoice", [{ payment_hash: hash }]).catch(() => null)) as { status?: string } | null;
      if (inv?.status === "Received") {
        await this.collect(hash);
        this.toCollect.delete(hash);
        await this.settle(async () => !(await this.carries(hash)), 60_000);
      } else if (inv?.status === "Paid" || inv?.status === "Cancelled" || inv?.status === "Expired") {
        this.toCollect.delete(hash);
        this.preimages.delete(hash);
        await this.persist();
      }
    }
  }

  /** Does any of this pocket's channels still carry this payment? */
  private async carries(paymentHash: string): Promise<boolean> {
    const ids = this.channelIds();
    return (await this.listChannels()).some((c) => ids.includes(c.channel_id) && !!c.pending_tlcs?.some((t) => t.payment_hash === paymentHash));
  }

  /** The creator's background loop: sign, collect, keep the pool full. Stops when `stop()` is true. */
  async serve(stop: () => boolean): Promise<void> {
    let nextPoolCheck = 0;
    let nextUpkeep = 0;
    let activeUntil = 0;
    while (!stop()) {
      let sent = false;
      if (Date.now() >= nextUpkeep) {
        nextUpkeep = Date.now() + UPKEEP_MS;
        // Renew the sign-in a week before it lapses, and bring home the money of any channel that
        // was closed on chain (a force close by the hub needs this pocket's settlement signature).
        await this.renewTokenIfDue().catch(() => undefined);
        await this.answerWatchtower().catch(() => undefined);
      }
      try {
        sent = await this.pump();
        if (this.refuseAfterCommit.size) await this.refundRefused();
        if (this.toCollect.size) await this.collectArrived();
      } catch { /* the next round retries */ }
      // A payment is several signing rounds, each answered by the other side within moments: after
      // signing, look again quickly for a while instead of waiting the idle interval each round
      // (receiving took ~9 s at one round per 1.5 s; 6 Dec).
      if (sent) activeUntil = Date.now() + SERVE_ACTIVE_WINDOW_MS;
      if (Date.now() >= nextPoolCheck) {
        nextPoolCheck = Date.now() + POOL_CHECK_MS;
        await this.fillHashPool().catch(() => undefined);
      }
      await sleep(sent ? 20 : Date.now() < activeUntil ? SERVE_ACTIVE_POLL_MS : SERVE_IDLE_POLL_MS);
    }
  }

  /** Run the signing loop until `done()` holds or the time runs out. */
  async settle(done: () => Promise<boolean>, timeoutMs = 120_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const sent = await this.pump();
      if (this.refuseAfterCommit.size) await this.refundRefused();
      if (this.toCollect.size) await this.collectArrived();
      if (await done()) return true;
      await sleep(sent ? 20 : 300);
    }
    return false;
  }

  private requireChannel(): string {
    if (!this.channelId) throw new Error("This pocket has no channel yet");
    return this.channelId;
  }

  private async listChannels(): Promise<HubChannel[]> {
    const res = (await this.hub("list_channels", [{ pubkey: this.config.lspNodeId, include_closed: true }])) as { channels: HubChannel[] };
    return res.channels;
  }

  private async channelById(channelId: string | null): Promise<HubChannel | null> {
    if (!channelId) return null;
    return (await this.listChannels()).find((c) => c.channel_id === channelId) ?? null;
  }

  /** The hub's view of the CKB channel, or of the token channel when `asset` names the token. */
  async channel(asset: AssetChoice = "ckb"): Promise<HubChannel | null> {
    if (!isToken(asset)) return this.channelById(this.channelId);
    return this.channelById(this.tokenRecord(asset)?.channelId ?? null);
  }

  /** One channel's balance in its own units: shannons for CKB, token units for a token. */
  async balance(asset: AssetChoice = "ckb"): Promise<DisplayedBalance | null> {
    const c = await this.channel(asset);
    return c ? displayedBalance(c) : null;
  }

  /**
   * Every balance at once, per asset, from one read of the hub: the CKB channel, the token channel,
   * the CKB the token channel keeps locked, and the fee reserve. Amounts are never mixed: CKB in
   * shannons, the token in its own units.
   */
  async balances(): Promise<PocketBalances> {
    const [all, feeReserve] = await Promise.all([this.listChannels(), this.feeReserveBalance()]);
    const view = (asset: AssetChoice, id: string | null): AssetBalance | null => {
      const c = id ? all.find((x) => x.channel_id === id) : undefined;
      if (!c || !id) return null;
      const name = c.state?.state_name;
      return { asset, channelId: id, balance: displayedBalance(c), closed: name === "Closed" || name === "ShuttingDown", ready: name === "ChannelReady" };
    };
    const tokens: TokenBalance[] = [];
    for (const t of this.tokenChannels) {
      const v = view(t.asset, t.channelId);
      if (v) tokens.push({ ...v, asset: t.asset, ckbLocked: v.closed ? 0n : BigInt(t.ckbLocked) });
    }
    return {
      ckb: view("ckb", this.channelId),
      tokens,
      token: tokens[0] ?? null,
      tokenChannelCkbLocked: tokens.reduce((sum, t) => sum + t.ckbLocked, 0n),
      feeReserve,
    };
  }

  /** Where taken-out money goes: the lock script the money came from. */
  async exitScript(asset: AssetChoice = "ckb"): Promise<Script | null> {
    const raw = await this.exitRaw(asset);
    return raw ? (JSON.parse(raw) as { local: Script }).local : null;
  }

  /** The exit record (JSON) of the channel for `asset`, or null. */
  private async exitRaw(asset: AssetChoice): Promise<string | null> {
    if (!isToken(asset)) {
      const raw = await this.meta.get(utf8("exit"));
      return raw ? fromUtf8(raw) : null;
    }
    const t = this.tokenRecord(asset);
    return t ? this.tokenExitRaw(t.channelId) : null;
  }

  /**
   * A token channel's exit record. Each is kept under its channel's id; a pocket saved when it could
   * hold one token kept that one's under "exit_token", which still counts for that channel.
   */
  private async tokenExitRaw(channelId: string): Promise<string | null> {
    const own = await this.meta.get(utf8(`exit_token:${channelId}`));
    if (own) return fromUtf8(own);
    const legacy = await this.meta.get(utf8("exit_token"));
    if (!legacy) return null;
    const text = fromUtf8(legacy);
    return (JSON.parse(text) as { channelId?: string }).channelId === channelId ? text : null;
  }

  /** What Fiber keeps aside from this pocket's CKB funding (see channelReserve), or null if unknown. */
  async reserve(): Promise<bigint | null> {
    if (!this.channelId) return null;
    const [funding, ch] = await Promise.all([this.meta.get(utf8(`funding:${this.channelId}`)), this.channel()]);
    return ch ? channelReserve(funding ? BigInt(fromUtf8(funding)) : null, ch) : null;
  }

  /** Is any payment still moving through this asset's channel (so taking out or adding money must wait)? */
  async paymentsMoving(asset: AssetChoice = "ckb"): Promise<boolean> {
    return movingPayments(await this.channel(asset)).length > 0;
  }

  /** Is this channel closed (money taken out), so a new one must be set up to pay again? */
  async isClosed(asset: AssetChoice = "ckb"): Promise<boolean> {
    const c = await this.channel(asset);
    const closing = (name: string | null | undefined) => name === "Closed" || name === "ShuttingDown";
    if (closing(c?.state?.state_name)) return true;
    // The pocket's own view can lag the hub by a long time after a close it didn't sign (a force
    // close while its runtime slept): ask the hub's record too.
    if (c?.channel_id && this.api.hubChannelState) {
      const hub = await this.api.hubChannelState(c.channel_id).catch(() => null);
      if (closing(hub)) return true;
    }
    return false;
  }

  /**
   * Take everything out (T-11): co-sign a cooperative close that pays the whole balance to the
   * address the money came from, less this side's share of the network fee. Refused while any
   * payment is still in the channel, because held money must finish first. For the token channel
   * the tokens and the CKB the channel kept locked both go back to that address.
   */
  async takeOut(feeRatePerKb = TAKE_OUT_FEE_RATE, asset: AssetChoice = "ckb"): Promise<{ closeFee: bigint }> {
    const channelId = this.channelFor(asset);
    const exitRaw = await this.exitRaw(asset);
    if (!exitRaw) throw new Error("This pocket does not know where to send its money. Use your recovery kit to take it out.");
    const exit = JSON.parse(exitRaw) as { channelId: string; local: unknown; remote: unknown };
    if (exit.channelId !== channelId) throw new Error("This pocket's exit record is for another channel");
    const ch = await this.channelById(channelId);
    if (ch?.state?.state_name !== "ChannelReady") throw new Error("This pocket is not open, so there is nothing to take out");
    // Only payments still moving block it; decided ones (a refunded hold) are acknowledged in the
    // round the settle loop below signs before Fiber closes (rules.ts movingPayments).
    if (movingPayments(ch).length) throw new TakeOutBlocked();
    const udt = isToken(asset) ? JSON.stringify(asset.typeScript) : "";
    const deps = FUNDING_LOCK_DEPS + (isToken(asset) ? asset.cellDeps.length : 0);
    const fee = JSON.parse(await this.call((w) => w.authorizeCloseAsset(channelId, JSON.stringify(exit.local), JSON.stringify(exit.remote), udt, deps, feeRatePerKb, 0))) as { local_fee_share: number };
    await this.saveKit();
    await this.meta.put(utf8(`taken_out:${channelId}`), utf8("1"));
    await this.hub("shutdown_channel", [{ channel_id: channelId, close_script: exit.local, force: false }]);
    const closed = await this.settle(async () => (await this.channelById(channelId))?.state?.state_name === "Closed", 300_000);
    if (!closed) throw new Error("The hub has not finished closing yet. Your money is safe; check again in a few minutes.");
    return { closeFee: BigInt(fee.local_fee_share) };
  }

  /**
   * The channel scripts and epoch length this pocket verifies the hub's opening against. On testnet
   * and mainnet they are pinned in network.ts, from Fiber's own deployments, never taken from
   * Tsunagu's server. On
   * the dev chain they come from the locally deployed contract binaries (Data2 hashes). A token
   * channel's commitment also carries the token's own deps.
   */
  private async openingNetwork(asset: AssetChoice = "ckb"): Promise<string> {
    const commitmentDeps = FUNDING_LOCK_DEPS + (isToken(asset) ? asset.cellDeps.length : 0);
    const profile = networkProfile(this.config.chain);
    if (profile.deployment) {
      return JSON.stringify({
        funding_lock: ccc.hexFrom(ccc.Script.from(profile.deployment.fundingLock).toBytes()),
        commitment_lock: ccc.hexFrom(ccc.Script.from(profile.deployment.commitmentLock).toBytes()),
        commitment_cell_deps: commitmentDeps,
        epoch_duration_ms: profile.epochDurationMs,
        minimum_shutdown_fee: MINIMUM_SHUTDOWN_FEE,
      });
    }
    const { fundingLock, commitmentLock } = await this.api.contracts();
    const network = JSON.parse(this.wasm.TsunaguWallet.openingNetworkJson(fundingLock, commitmentLock, isToken(asset), profile.epochDurationMs, MINIMUM_SHUTDOWN_FEE)) as Record<string, unknown>;
    return JSON.stringify({ ...network, commitment_cell_deps: commitmentDeps });
  }

  /** Open the pocket's channel with the hub, funded by `sign` (the user's wallet). */
  async openChannel(opts: { fundingShannons: bigint; shutdownScript: unknown; fundingLockScript: unknown; fundingLockScriptCellDeps?: unknown[]; fundingFeeRate?: bigint; sign: FundingSigner }): Promise<void> {
    // Below this the hub never answers: Fiber sets ~100 CKB aside and auto-accepts only openings
    // that bring at least 100 CKB after that, so a smaller one waits in NegotiatingFunding forever.
    const refused = pocketFundingRefusal(opts.fundingShannons);
    if (refused) throw new Error(refused);
    const material = JSON.parse(await this.call((w) => w.allocatePendingChannel()));
    const network = await this.openingNetwork();
    const opened = JSON.parse(await this.call((w) => w.openTenantChannel(JSON.stringify({
      pubkey: this.config.lspNodeId, public: false, funding_amount: hex(opts.fundingShannons), commitment_fee_rate: "0x3e8",
      commitment_delay_epoch: "0x10000000001", shutdown_script: opts.shutdownScript, funding_lock_script: opts.fundingLockScript,
      // A wallet lock the hub doesn't know (JoyID, for one) needs its cell deps in the funding tx.
      ...(opts.fundingLockScriptCellDeps ? { funding_lock_script_cell_deps: opts.fundingLockScriptCellDeps } : {}),
      ...(opts.fundingFeeRate ? { funding_fee_rate: hex(opts.fundingFeeRate) } : {}),
      external_channel_signer: material,
    }), network))) as { channel_id: string; unsigned_funding_tx: unknown };
    this.channelId = opened.channel_id;
    const remote = takeOpeningContext()?.remote_shutdown_script;
    if (!remote) throw new Error("The hub did not say where its share goes on close");
    const exit = utf8(JSON.stringify({ channelId: opened.channel_id, local: opts.shutdownScript, remote }));
    await this.meta.put(utf8("exit"), exit);
    // Kept per channel too: a later pocket replaces "exit", and this channel may still be closing.
    await this.meta.put(utf8(`exit:${opened.channel_id}`), exit);
    await this.remember(opened.channel_id, null);
    await this.saveKit(); // so the backup knows the channel and where its money goes from the start
    await this.meta.put(utf8(`funding:${opened.channel_id}`), utf8(opts.fundingShannons.toString()));
    await this.persist();
    await this.lockAfterExit(opened.channel_id, opened.unsigned_funding_tx, opts.sign);
  }

  /** Lock funds only after the pocket holds a verified way out (SDK checklist item 1). */
  private async lockAfterExit(channelId: string, unsignedFundingTx: unknown, sign: FundingSigner): Promise<void> {
    const exitReady = await this.settle(async () => {
      const e = JSON.parse(await this.call((w) => w.openingExitVerified(channelId))) as { has_verified_opening_exit: boolean; local_complete: boolean; remote_record: boolean };
      return e.has_verified_opening_exit && e.local_complete && e.remote_record;
    }, 60_000);
    if (!exitReady) throw new Error("The hub did not complete the opening exchange in time");
    const signed = (await sign(unsignedFundingTx)) as { signed_funding_tx: unknown };
    await this.hub("submit_signed_funding_tx", [{ channel_id: channelId, signed_funding_tx: signed.signed_funding_tx }]);
  }

  /** The lock of the pocket's plain-CKB fee reserve (a key derived from its root). */
  async feeReserveLock(): Promise<Script> {
    return JSON.parse(await this.call((w) => w.reserveLockJson())) as Script;
  }

  /** Plain CKB in the fee reserve, in shannons, read from the wallet's own chain source. */
  async feeReserveBalance(): Promise<bigint> {
    const lock = await this.feeReserveLock();
    const res = (await this.api.ckb("get_cells_capacity", [{ script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } }])) as { capacity: string } | null;
    return res ? BigInt(res.capacity) : 0n;
  }

  /**
   * Make sure the fee reserve holds at least `TOKEN_FEE_RESERVE_SHANNONS`, asking `fund` to send
   * what is missing and waiting (up to `waitMs`) until the chain shows it.
   */
  async ensureFeeReserve(fund: ReserveFunder | undefined, waitMs = 120_000): Promise<bigint> {
    const have = await this.feeReserveBalance();
    if (have >= TOKEN_FEE_RESERVE_SHANNONS) return have;
    if (!fund) throw new Error(`A token pocket keeps ${TOKEN_FEE_RESERVE_SHANNONS / 100_000_000n} CKB aside to pay network fees if it ever has to close on its own. Nothing was taken.`);
    await fund(await this.feeReserveLock(), TOKEN_FEE_RESERVE_SHANNONS - have);
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const now = await this.feeReserveBalance();
      if (now >= TOKEN_FEE_RESERVE_SHANNONS) return now;
      await sleep(1000);
    }
    throw new Error("The network has not confirmed the fee reserve yet. Nothing else was taken; try again in a minute.");
  }

  /**
   * Open the pocket's token channel beside its CKB channel. The wallet pays `tokenAmount` of the
   * token plus, in CKB, the channel's reserve (`tokenChannelCkbReserve`) and the funding fee; the
   * pocket's signer checks that exact debit before anything is signed. First the fee reserve is
   * made sure of, so that a force-closed token channel can always be settled.
   *
   * `replacingFailedOpening` names this pocket's previous token opening when the hub has recorded
   * it as failed. The pocket's own half of such an opening never reads Closed: Fiber keeps a tenant
   * channel whose signed external funding was submitted until its inputs are spent elsewhere
   * (fiber-lib `fiber/channel.rs`, TxAbort handling), yet that funding can never confirm because
   * the hub dropped its half. Only an opening that never became ready can be replaced this way.
   */
  async openTokenChannel(opts: {
    asset: PocketAsset; tokenAmount: bigint; shutdownScript: Script; fundingLockScript: unknown;
    fundingLockScriptCellDeps?: unknown[]; fundingFeeRate?: bigint; sign: FundingSigner; fundReserve?: ReserveFunder;
    replacingFailedOpening?: string;
  }): Promise<void> {
    if (opts.tokenAmount <= 0n) throw new Error(`Add some ${opts.asset.name} to open with. Nothing was taken.`);
    exactAmount(opts.tokenAmount);
    // One channel per token: another token may open beside it (RUSD and wBTC), the same one only
    // once the old channel is closed or its opening failed.
    const existing = this.tokenRecord(opts.asset);
    if (existing && !(await this.isClosed(existing.asset)) && !(await this.isFailedOpening(opts.replacingFailedOpening))) {
      throw new Error(`This pocket already holds ${existing.asset.name}. Take it out before opening another.`);
    }
    await this.ensureFeeReserve(opts.fundReserve);
    const material = JSON.parse(await this.call((w) => w.allocatePendingChannel()));
    const network = await this.openingNetwork(opts.asset);
    const opened = JSON.parse(await this.call((w) => w.openTenantChannel(JSON.stringify({
      pubkey: this.config.lspNodeId, public: false, funding_amount: hex(opts.tokenAmount), funding_udt_type_script: opts.asset.typeScript,
      commitment_fee_rate: "0x3e8", commitment_delay_epoch: "0x10000000001", shutdown_script: opts.shutdownScript, funding_lock_script: opts.fundingLockScript,
      ...(opts.fundingLockScriptCellDeps ? { funding_lock_script_cell_deps: opts.fundingLockScriptCellDeps } : {}),
      ...(opts.fundingFeeRate ? { funding_fee_rate: hex(opts.fundingFeeRate) } : {}),
      external_channel_signer: material,
    }), network))) as { channel_id: string; unsigned_funding_tx: unknown };
    const context = takeOpeningContext() as { remote_shutdown_script?: unknown; local_reserved_ckb_amount?: string } | null;
    const remote = context?.remote_shutdown_script;
    if (!remote) throw new Error("The hub did not say where its share goes on close");
    const ckbLocked = context?.local_reserved_ckb_amount ? BigInt(context.local_reserved_ckb_amount) : tokenChannelCkbReserve(opts.shutdownScript, opts.asset);
    const record = { channelId: opened.channel_id, asset: opts.asset, ckbLocked: ckbLocked.toString() };
    this.tokenChannels = [...this.tokenChannels.filter((t) => !sameScript(t.asset.typeScript, opts.asset.typeScript)), record];
    await this.meta.put(utf8(`exit_token:${opened.channel_id}`), utf8(JSON.stringify({ channelId: opened.channel_id, local: opts.shutdownScript, remote })));
    await this.remember(opened.channel_id, opts.asset);
    await this.saveKit();
    await this.persist();
    await this.lockAfterExit(opened.channel_id, opened.unsigned_funding_tx, opts.sign);
  }

  /** Is `channelId` this pocket's token opening, and did it never become ready? */
  private async isFailedOpening(channelId: string | undefined): Promise<boolean> {
    const t = this.tokenChannels.find((x) => x.channelId === channelId);
    if (!channelId || !t) return false;
    return (await this.channel(t.asset))?.state?.state_name !== "ChannelReady";
  }

  /** Is any token channel still open (so the fee reserve must stay)? */
  private async anyTokenOpen(): Promise<boolean> {
    for (const t of this.tokenChannels) if (!(await this.isClosed(t.asset))) return true;
    return false;
  }

  /**
   * Send the whole fee reserve back to the address the token channel's money came from. Needs
   * `api.sendTransaction`. Refused while the token channel is open: a force-close would then have
   * nothing to pay its settlement with.
   */
  async returnFeeReserve(feeRatePerKb = TAKE_OUT_FEE_RATE): Promise<{ amount: bigint; txHash: string } | null> {
    if (await this.anyTokenOpen()) throw new Error("The fee reserve stays while the token pocket is open");
    if (!this.api.sendTransaction) throw new Error("This app version can't send the fee reserve back yet. It stays safe in the pocket.");
    const first = this.tokenChannels[0];
    const destination = (first ? await this.exitScript(first.asset) : null) ?? (await this.exitScript());
    if (!destination) throw new Error("This pocket does not know where to send its money");
    const dep = await sighashDep(this.config.chain ?? "dev", (m, p) => this.api.ckb(m, p));
    const r = JSON.parse(await this.call((w) => w.sweepReserve(JSON.stringify(destination), JSON.stringify(dep), feeRatePerKb))) as { outcome: string; transaction?: unknown; amount?: number };
    if (r.outcome !== "signed" || !r.transaction) return null;
    const txHash = await this.api.sendTransaction(r.transaction);
    return { amount: BigInt(r.amount ?? 0), txHash };
  }

  /** Create a payment request for this pocket (an instant sale), in CKB or its token. Returns the invoice. */
  async request(amount: bigint, description: string, asset: AssetChoice = "ckb"): Promise<{ invoice: string; paymentHash: string }> {
    const channelId = this.channelFor(asset);
    const authorized = exactAmount(amount);
    const preimage = randomSecret();
    const paymentHash = this.wasm.TsunaguWallet.paymentHash(preimage);
    const now = Date.now();
    const lt = lockTimes({ kind: "instant", nowMs: now });
    const inv = (await this.api.tenant("new_invoice", [{
      amount: hex(amount), currency: networkProfile(this.config.chain).currency, description, expiry: "0xe10", allow_trampoline_routing: true,
      final_expiry_delta: "0x5265c00", payment_hash: paymentHash, hash_algorithm: "ckb_hash",
      ...(isToken(asset) ? { udt_type_script: asset.typeScript } : {}),
    }], this.token())) as { invoice_address: string };
    await this.call((w) => w.authorizeInvoice(channelId, JSON.stringify({
      payment_hash: paymentHash, hash_algorithm: "ckb_hash", inbound: true, amount: authorized,
      expires_at_ms: now + 3_600_000, min_tlc_expiry_delta_ms: 82_800_000, max_tlc_expiry_ms: lt.payeeMaxTlcExpiryMs,
    }), preimage));
    this.preimages.set(paymentHash, preimage);
    this.hashChannel.set(paymentHash, channelId);
    await this.persist();
    return { invoice: inv.invoice_address, paymentHash };
  }

  /** The creator's pledge public key C (hex). Fans encrypt their hold secrets to it (ADR-5). */
  async pledgePublicKey(): Promise<string> {
    const root = await this.call((w) => w.rootSecretHex());
    const key = this.wasm.CreatorPledgeKey.fromRoot(root);
    try { return key.publicKey(); } finally { key.free(); }
  }

  /**
   * Settle a filled order's holds: open each fan's pledge with the creator's key and the oracle's
   * signature, release the secret, and settle. A pledge that does not open to its hash yields a
   * blame proof instead, and that hold is cancelled so the fan's money goes back.
   *
   * `beforeCollect` runs with each opened secret before that hold is collected (a commission wraps
   * its file key under it). If it fails, that hold is not collected now, so nobody is charged for
   * something they can't open; it can be confirmed again.
   */
  async settleHolds(holds: readonly HeldPledge[], attestation: unknown, beforeCollect?: (paymentHash: string, preimage: string) => Promise<void>): Promise<SettleOutcome[]> {
    const root = await this.call((w) => w.rootSecretHex());
    const key = this.wasm.CreatorPledgeKey.fromRoot(root);
    const out: SettleOutcome[] = [];
    try {
      for (const h of holds) {
        try {
          const opened = JSON.parse(key.open(JSON.stringify(h.pledge), JSON.stringify(attestation))) as { outcome: string; preimage?: string; proof?: unknown };
          if (opened.outcome === "preimage" && opened.preimage) {
            const preimage = opened.preimage.startsWith("0x") ? opened.preimage : `0x${opened.preimage}`;
            if (beforeCollect) await beforeCollect(h.paymentHash, preimage);
            // Kept apart from the pool: a hold's secret is the fan's, on a sha256 hash, and is never
            // authorized as one of this pocket's own sales (QA area D, D-1).
            this.holdSecrets.set(h.paymentHash, preimage);
            await this.collect(h.paymentHash);
            this.held.delete(h.paymentHash);
            out.push({ paymentHash: h.paymentHash, outcome: "settled" });
          } else {
            await this.cancelHold(h.paymentHash);
            out.push({ paymentHash: h.paymentHash, outcome: "blame", proof: opened.proof });
          }
        } catch (e) {
          out.push({ paymentHash: h.paymentHash, outcome: "failed", error: e instanceof Error ? e.message : String(e) });
        }
      }
    } finally {
      key.free();
    }
    // Sign until every settled hold has left its channel, so both balances are final. Each takes
    // its own signing rounds, so the limit grows with the number of holds (30 holds took over
    // the 2 minutes once allowed, leaving 29 unfinished until the pocket next opened).
    const settled = new Set(out.filter((o) => o.outcome === "settled").map((o) => o.paymentHash));
    const ids = this.channelIds();
    await this.settle(async () => !(await this.listChannels()).some((c) => ids.includes(c.channel_id) && c.pending_tlcs?.some((t) => settled.has(t.payment_hash))), SETTLE_BASE_MS + SETTLE_PER_HOLD_MS * settled.size);
    return out;
  }

  /** Give a held payment back to its fan (deadline missed, order closed, or a bad pledge). */
  async cancelHold(paymentHash: string): Promise<void> {
    const channelId = await this.channelOfHash(paymentHash);
    await this.call((w) => w.authorizeCancellation(channelId, paymentHash)).catch(() => undefined);
    // Cancelled already (an earlier try, or the order's last look): only the signing is left. Asking
    // the hub to cancel it again is refused, and every 30 s that refusal stopped the refund short.
    const invoice = (await this.hub("get_invoice", [{ payment_hash: paymentHash }]).catch(() => null)) as { status?: string } | null;
    if (invoice?.status !== "Cancelled") await this.hub("cancel_invoice", [{ payment_hash: paymentHash }]);
    this.held.delete(paymentHash);
    await this.settle(async () => !(await this.carries(paymentHash)), 60_000);
  }

  /** Release the secret for a request whose payment has arrived (Received). */
  async collect(paymentHash: string): Promise<void> {
    const channelId = await this.channelOfHash(paymentHash);
    const preimage = this.preimages.get(paymentHash) ?? this.holdSecrets.get(paymentHash);
    if (!preimage) throw new Error("This pocket did not create that request");
    await this.call((w) => w.authorizePreimageRelease(channelId, paymentHash, preimage, Date.now()));
    await this.hub("settle_invoice", [{ payment_hash: paymentHash, payment_preimage: preimage }]);
  }

  /**
   * Pay an invoice: `listedPrice` is what the payer pays in total; the fee is the hub's (T-15).
   * From the CKB channel, or with `asset` the token channel; the invoice must be in that asset.
   * "Pending" means the money left this pocket but the payee has not accepted it yet (for
   * example, the creator is offline and the hub holds it). It then either completes or comes back
   * by itself; `follow()` keeps signing until it does. `waiting`, when given, says the server has
   * read the payment as held for an away payee: it is Pending then, without waiting out `waitMs`.
   */
  async pay(invoice: string, paymentHash: string, listedPrice: bigint, hold?: { deadlineMs: number; hashAlgorithm: "sha256" | "ckb_hash"; finalExpiryDeltaMs?: number }, waitMs = PAY_WAIT_MS, asset: AssetChoice = "ckb", waiting?: () => Promise<boolean>, instantHashAlgorithm: PoolAlgorithm = "ckb_hash", tlcExpiryLimitMs?: number, routingFeeAtLeast?: bigint): Promise<PayOutcome> {
    const channelId = this.channelFor(asset);
    const share = platformFee(listedPrice, this.config.platformFeeBasisPoints);
    // A payment of a few sats has a 1% routing budget that rounds to nothing, and the hub can't route
    // it then (a 52-sat take-out to Lightning failed this way). The caller may name a floor; the
    // payer's price already includes it, so this only spends what was shown as "at most".
    const fee = routingFeeAtLeast !== undefined && share.fee < routingFeeAtLeast ? routingFeeAtLeast : share.fee;
    const payeeAmount = fee === share.fee ? share.payeeAmount : listedPrice - fee;
    if (payeeAmount <= 0n) throw new Error("The payment is smaller than its routing fee");
    const maxFeeRatePerThousand = fee === share.fee ? share.maxFeeRatePerThousand : (fee * 1000n + payeeAmount - 1n) / payeeAmount;
    const amount = exactAmount(payeeAmount + fee);
    const now = Date.now();
    const lt = hold
      ? lockTimes({ kind: "hold", nowMs: now, deadlineMs: hold.deadlineMs, ...(hold.finalExpiryDeltaMs ? { finalExpiryDeltaMs: hold.finalExpiryDeltaMs } : {}) })
      : lockTimes({ kind: "instant", nowMs: now });
    await this.call((w) => w.authorizePayment(channelId, JSON.stringify({
      payment_hash: paymentHash, hash_algorithm: hold?.hashAlgorithm ?? instantHashAlgorithm, inbound: false, amount,
      expires_at_ms: now + 3_600_000, min_tlc_expiry_delta_ms: 3_600_000, max_tlc_expiry_ms: now + 15 * 86_400_000,
    })));
    this.hashChannel.set(paymentHash, channelId);
    await this.api.tenant("send_payment", [{
      invoice, max_fee_amount: hex(fee), max_fee_rate: hex(maxFeeRatePerThousand > 5n ? maxFeeRatePerThousand : 5n),
      trampoline_hops: [this.config.lspNodeId], tlc_expiry_limit: hex(BigInt(tlcExpiryLimitMs ?? lt.payerTlcExpiryLimitMs)),
    }], this.token());
    return this.follow(paymentHash, waitMs, waiting);
  }

  /**
   * Keep signing for an outgoing payment until it is final or `waitMs` passes, or, with `waiting`,
   * until the server reads it as held for a payee who is away (asked every few seconds): a treat to
   * an away creator sat on "Sending…" for the whole wait, 20 s to over 3 minutes (QA area D, M-5).
   */
  async follow(paymentHash: string, waitMs: number, waiting?: () => Promise<boolean>): Promise<PayOutcome> {
    let status: PayOutcome = "Pending";
    let nextAsk = Date.now() + WAITING_ASK_MS;
    await this.settle(async () => {
      const p = (await this.hub("get_payment", [{ payment_hash: paymentHash }])) as { status: string };
      if (p.status === "Success" || p.status === "Failed") status = p.status;
      if (status !== "Pending") return true;
      if (!waiting || Date.now() < nextAsk) return false;
      nextAsk = Date.now() + WAITING_ASK_MS;
      return waiting().catch(() => false);
    }, waitMs);
    if (status === "Pending") return status;
    // Keep signing until the channel no longer carries this payment: the hub needs our last
    // signatures to fold it into both balances, and the user may leave the page right after.
    await this.settle(async () => !(await this.carries(paymentHash)), 60_000);
    return status;
  }

  /** Settlement contracts configured in the WASM for this network (needed to sign a settlement). */
  private settlementReady: Promise<void> | null = null;

  private configureSettlement(): Promise<void> {
    this.settlementReady ??= (async () => {
      const wasm = this.wasm;
      if (!wasm.configureChain || !wasm.configureDeployed) throw new Error("This app version can't sign a settlement yet");
      const ckb = (m: string, p: unknown[]) => this.api.ckb(m, p);
      if (networkProfile(this.config.chain).deployment) {
        const deps = await deployedDeps(this.config.chain ?? "dev", ckb);
        await wasm.configureDeployed(JSON.stringify(deps.funding), JSON.stringify(deps.settlement));
      } else {
        const c = await this.api.contracts();
        if (!c.auth) throw new Error("The dev chain's auth contract is missing");
        await wasm.configureChain(c.auth, c.fundingLock, c.commitmentLock);
      }
      const assets = (await this.history()).map((h) => h.asset).filter((a): a is PocketAsset => !!a);
      if (assets.length && wasm.configureAssets) await wasm.configureAssets(await trustedAssetsJson(assets, ckb));
    })().catch((e: unknown) => { this.settlementReady = null; throw e; });
    return this.settlementReady;
  }

  /** Channels whose settlement this pocket has signed this session. */
  private readonly settlementSigned = new Set<string>();
  /** Why the last settlement could not be signed (the fee reserve is short), per channel. */
  private readonly settlementBlocked = new Map<string, string>();
  /** The last error signing a channel's settlement, per channel (retried every round). */
  private readonly settlementProblem = new Map<string, string>();

  /**
   * Every channel of this pocket that has closed, or is closing, and where its money stands, read
   * from the chain through the pocket's own chain source: "closing" until the closing transaction
   * is committed, "waiting" through the network's safety wait, "returning" once this pocket signed
   * the settlement, "returned" once the chain shows the settlement complete, with the transactions
   * that paid the pocket's exit address as proof.
   */
  async closures(): Promise<ChannelClosure[]> {
    const history = await this.history();
    if (!history.length) return [];
    const listed = await this.listChannels().catch(() => [] as HubChannel[]);
    const ckb = (m: string, p: unknown[]) => this.api.ckb(m, p);
    const out: ChannelClosure[] = [];
    for (const h of history) {
      const c = listed.find((x) => x.channel_id === h.channelId) as (HubChannel & { channel_outpoint?: string | null; shutdown_transaction_hash?: string | null }) | undefined;
      // An opening that never reached the chain (aborted, ADR-27) holds no money to bring home.
      if (!c?.channel_outpoint) continue;
      const state = c.state?.state_name ?? null;
      // The chain is the last word: a pocket's own view of a channel the hub force-closed while its
      // runtime slept can still read ChannelReady (QA, 9 Dec), but its funding cell is spent.
      const closingTx = await closingTransaction(ckb, c.channel_outpoint).catch(() => null);
      if (state !== "Closed" && state !== "ShuttingDown" && !closingTx) continue;
      const destination = await this.exitOf(h.channelId, h.asset);
      if (!destination) continue;
      const settlement = closingTx ? await settlementOf(ckb, closingTx, destination, h.asset?.typeScript ?? null).catch(() => null) : null;
      const takenOut = !!(await this.meta.get(utf8(`taken_out:${h.channelId}`)));
      const waitEndsAt = closingTx && settlement && !settlement.complete
        ? await safetyWaitEndsAt(ckb, closingTx, COMMITMENT_DELAY_EPOCHS * networkProfile(this.config.chain).epochDurationMs).catch(() => null)
        : null;
      out.push({
        channelId: h.channelId, asset: h.asset, destination, closingTx, byYou: takenOut,
        stage: closureStage({ closingTx, complete: settlement?.complete ?? false, signed: this.settlementSigned.has(h.channelId) }),
        arrived: settlement?.arrived ?? 0n, proofTxs: settlement?.paidBy ?? [], waitEndsAt,
        needsFeeReserve: this.settlementBlocked.get(h.channelId) ?? null,
        problem: this.settlementProblem.get(h.channelId) ?? null,
      });
    }
    return out;
  }

  /**
   * One round of bringing closed channels' money home: for each channel that is closing and not yet
   * settled, answer the hub's watchtower with this pocket's settlement signature, paying its share
   * to the exit script recorded at opening. The same signing lost-phone recovery does (T-17), here
   * on the live pocket, so a force close by the hub never strands the money (audit 09 P1-1). Safe to
   * call repeatedly: before the safety wait ends the watchtower has nothing to ask. True when a
   * signature was sent.
   */
  async answerWatchtower(): Promise<boolean> {
    const closing = (await this.closures()).filter((c) => c.stage !== "returned");
    let sent = false;
    for (const c of closing) {
      // fiber-json-types WatchtowerSigningStatus is tagged by `type` (channel.rs).
      const status = await this.hub("get_watchtower_signing_status", [{ channel_id: c.channelId }]).catch(() => null) as { status?: { type?: string } } | null;
      if (status?.status?.type !== "ExternalFundingRequired") continue;
      try {
        await this.configureSettlement();
        const r = JSON.parse(await this.call((w) => w.signWatchtower(c.channelId, JSON.stringify(status), JSON.stringify(c.destination), SETTLEMENT_MAX_FEE))) as { outcome: string; params?: unknown; reason?: string };
        if (r.outcome === "needs_fee_input") { this.settlementBlocked.set(c.channelId, r.reason ?? "the fee reserve is empty"); continue; }
        if (r.outcome === "submit" && r.params) {
          await this.hub("submit_watchtower_signature", [r.params]);
          this.settlementBlocked.delete(c.channelId);
          this.settlementProblem.delete(c.channelId);
          this.settlementSigned.add(c.channelId);
          sent = true;
        }
      } catch (e) {
        // Kept, shown and retried next round: one channel's refusal never stops another's.
        this.settlementProblem.set(c.channelId, e instanceof Error ? e.message : String(e));
        this.trace(c.channelId, "settlement-refused", String(e));
      }
    }
    return sent;
  }
}

/** SHA-256 of a 32-byte hex secret, as 0x-prefixed hex: the payment hash a Lightning payment uses. */
async function sha256Hex(secretHex: string): Promise<string> {
  const bytes = Uint8Array.from(secretHex.slice(2).match(/../g) ?? [], (x) => parseInt(x, 16));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `0x${[...digest].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const utf8 = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromUtf8 = (h: string) => new TextDecoder().decode(Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16)));
