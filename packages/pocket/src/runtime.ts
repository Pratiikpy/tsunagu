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
import { lockTimes, platformFee } from "@tsunagu/core";
import { ccc } from "@ckb-ccc/core";
import { sealKit, type SealedKit } from "./kit.js";
import { channelReserve, displayedBalance, onSignerRefusal, type ChannelView, type DisplayedBalance } from "./rules.js";
import type { SignerStore } from "./idb-store.js";

/** The subset of the generated WASM bindings the runtime uses. */
export interface WasmWallet {
  tenantId(): string;
  tenantToken(): string | undefined;
  rootSecretHex(): string;
  sessionStateJson(): string;
  beginRegistration(lspNodeId: string, nowMs: number): string;
  finishRegistration(resultJson: string): void;
  allocatePendingChannel(): Promise<string>;
  openTenantChannel(requestJson: string, networkJson: string): Promise<string>;
  openingExitVerified(channelId: string): Promise<string>;
  handleChannelStatus(channelId: string, statusJson: string, nowMs: number, autoConfirm: boolean): Promise<string>;
  authorizeInvoice(channelId: string, termsJson: string, preimage: string): Promise<unknown>;
  authorizeHoldInvoice(channelId: string, termsJson: string): Promise<unknown>;
  authorizePayment(channelId: string, termsJson: string): Promise<unknown>;
  authorizeFulfillment(channelId: string, paymentHash: string, preimage: string): Promise<unknown>;
  authorizeClose(channelId: string, localScriptJson: string, remoteScriptJson: string, localFeeRate: number, remoteFeeRate: number): Promise<string>;
  authorizeCancellation(channelId: string, paymentHash: string): Promise<unknown>;
  authorizePreimageRelease(channelId: string, paymentHash: string, preimage: string, nowMs: number): Promise<string>;
  exportRecoveryKit(): Promise<string>;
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
  saveKit(sealed: SealedKit): Promise<void>;
  contracts(): Promise<{ fundingLock: Uint8Array; commitmentLock: Uint8Array }>;
  /** Upload fresh pool hashes (never the secrets). */
  uploadHashes(hashes: string[]): Promise<void>;
  /** How many published hashes no request has used yet, as the server counts them. */
  unusedHashes(): Promise<number>;
  /**
   * The server's record of a request made for this pocket: on one of its pool hashes (an instant
   * sale), or on a fan's hash for a group-order hold, with the time the hold may last until.
   */
  requestTerms(paymentHash: string): Promise<RequestTerms | null>;
}

export interface RequestTerms {
  amount: string;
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

export interface PocketConfig {
  readonly lspNodeId: string;
  readonly platformFeeBasisPoints: number;
  /** Which chain the hub runs on; decides the channel scripts and epoch length the pocket trusts. */
  readonly chain?: "dev" | "testnet";
  /** Key from the passkey PRF (kit.ts). Without it no signature is ever sent. */
  readonly kitKey: CryptoKey;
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
 * Fiber's channel scripts on the CKB testnet (fiber-scripts deployment 2025-02-28, as listed in
 * Fiber v0.11.0-rc2 config/testnet/config.yml) and the testnet's epoch length (~4 hours).
 */
export const FIBER_TESTNET = {
  fundingLock: { codeHash: "0x6c67887fe201ee0c7853f1682c0b77c0e6214044c156c7558269390a8afa6d7c", hashType: "type", args: "0x" },
  commitmentLock: { codeHash: "0x740dee83f87c6f309824d8fd3fbdd3c8380ee6fc9acc90b1a748438afcdf81d8", hashType: "type", args: "0x" },
  epochDurationMs: 4 * 3600 * 1000,
} as const;
/** The dev chain mines an epoch in about two seconds. */
const DEV_EPOCH_MS = 2000;
/** Protocol reserve added to the settlement capacity on close, in shannons (1 CKB). */
const MINIMUM_SHUTDOWN_FEE = 100_000_000;
const POOL_UPLOAD_MAX = 50;
const POOL_CHECK_MS = 3000;
/** How long `pay` waits for the payee before reporting the payment as still on its way. */
export const PAY_WAIT_MS = 45_000;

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
/**
 * The smallest opening the hub accepts: Fiber's default auto-accept minimum (100 CKB, after the
 * set-aside) plus the ~100 CKB it sets aside for closing (seen on testnet: 150 CKB showed 50).
 */
export const MIN_POCKET_FUNDING_SHANNONS = 200n * 100_000_000n;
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
  /** Pool hashes authorized for an arriving payment, waiting to be collected. */
  private readonly toCollect = new Set<string>();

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
    const [root, state, channel] = await Promise.all([meta.get(utf8("root")), meta.get(utf8("state")), meta.get(utf8("channel"))]);
    if (!root || !state) return null;
    const wallet = await wasm.TsunaguWallet.openDurable(fromUtf8(root), fromUtf8(state));
    const pocket = new Pocket(wasm, wallet, api, meta, config, channel ? fromUtf8(channel) : null);
    pocket.tokenCache = wallet.tenantToken();
    pocket.tenantIdCache = wallet.tenantId();
    const kitVersion = await meta.get(utf8("kit_version"));
    if (kitVersion) pocket.kitVersion = Number(fromUtf8(kitVersion));
    const pool = await meta.get(utf8("pool"));
    for (const [hash, secret] of Object.entries(pool ? (JSON.parse(fromUtf8(pool)) as Record<string, string>) : {})) pocket.preimages.set(hash, secret);
    return pocket;
  }

  get tenantId(): string {
    return this.tenantIdCache;
  }

  private token(): string {
    if (!this.tokenCache) throw new Error("This pocket is not registered with the hub yet");
    return this.tokenCache;
  }

  private async persist(): Promise<void> {
    const [root, state] = await this.call((w) => [w.rootSecretHex(), w.sessionStateJson()] as const);
    await this.meta.put(utf8("root"), utf8(root));
    await this.meta.put(utf8("state"), utf8(state));
    if (this.channelId) await this.meta.put(utf8("channel"), utf8(this.channelId));
    await this.meta.put(utf8("pool"), utf8(JSON.stringify(Object.fromEntries(this.preimages))));
  }

  /**
   * The secret behind one of this pocket's own pooled hashes, so the creator's page can seal an
   * unlock's content key to it (LLD §6.5). It never leaves this device in the clear.
   */
  secretForPooledHash(paymentHash: string): string | null {
    return this.preimages.get(paymentHash) ?? null;
  }

  /** A payment this pocket made, once it succeeded: its secret, which opens what was bought. */
  async paymentSecret(paymentHash: string): Promise<string | null> {
    const p = (await this.api.tenant("get_payment", [{ payment_hash: paymentHash }], this.token()).catch(() => null)) as { status?: string; payment_preimage?: string } | null;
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
    return fresh.length;
  }

  /** Write-ahead backup: the server holds a kit that covers every signature we send (ADR-14). */
  private async saveKit(): Promise<void> {
    // The version only ever grows, across reloads too: the server refuses an older kit.
    this.kitVersion += 1;
    await this.meta.put(utf8("kit_version"), utf8(String(this.kitVersion)));
    // The kit carries where the money goes (the exit script and channel), so a new phone holding
    // only the passkey can settle to the user's own address (kit payload v2; see recovery.ts).
    const exit = await this.meta.get(utf8("exit"));
    const kit = await this.call((w) => w.exportRecoveryKit());
    const payload = JSON.stringify({ v: 2, kit, exit: exit ? (JSON.parse(fromUtf8(exit)) as unknown) : null });
    await this.api.saveKit(await sealKit(payload, this.config.kitKey, this.kitVersion));
  }

  /** One round of the signing loop. Returns true when a signature was sent. */
  /**
   * One signing round. Single-flight: the serve loop and any foreground action (a payment, a
   * settlement, a cancellation) may call this at the same time, and must share one round rather
   * than read the same signing status and answer it twice.
   */
  async pump(): Promise<boolean> {
    this.pumping ??= this.pumpOnce().finally(() => { this.pumping = null; });
    return this.pumping;
  }

  private pumping: Promise<boolean> | null = null;
  private lastTrace = "";

  /** Debug-level record of what the signer decided, written only when it changes (hidden in normal consoles). */
  private trace(kind: string, detail: string): void {
    const line = `${kind} ${detail}`.slice(0, 400);
    if (line === this.lastTrace) return;
    this.lastTrace = line;
    // eslint-disable-next-line no-console -- debug level: hidden in normal consoles, kept for support
    console.debug(`[pocket ${this.channelId?.slice(0, 10) ?? ""}] ${line}`);
  }

  private async pumpOnce(): Promise<boolean> {
    const channelId = this.requireChannel();
    const res = (await this.api.tenant("get_channel_signing_status", [{ channel_id: channelId }], this.token())) as { status: unknown };
    let outcome: { outcome: string; method?: string; params?: unknown };
    try {
      outcome = JSON.parse(await this.call((w) => w.handleChannelStatus(channelId, JSON.stringify(res.status), Date.now(), true)));
    } catch (e) {
      this.trace("refused", String(e));
      await this.resolveRefusal(String(e));
      return false;
    }
    this.trace(outcome.outcome, outcome.method ?? "");
    if (outcome.outcome === "submit" && outcome.method) {
      await this.saveKit();
      await this.api.tenant(outcome.method, [outcome.params], this.token());
      await this.persist();
      return true;
    }
    if (outcome.outcome === "denied") throw new Error("The pocket's signing policy refused this request");
    return false;
  }

  private async resolveRefusal(message: string): Promise<void> {
    const channelId = this.requireChannel();
    const channel = await this.channel();
    const pending = channel?.pending_tlcs ?? [];
    for (const tlc of pending) {
      if (tlc.status.Outbound) {
        const pay = (await this.api.tenant("get_payment", [{ payment_hash: tlc.payment_hash }], this.token()).catch(() => null)) as { payment_preimage?: string } | null;
        const action = onSignerRefusal(message, { preimage: pay?.payment_preimage ?? null });
        const preimage = pay?.payment_preimage;
        if (action.kind === "approve_fulfillment" && preimage) {
          await this.call((w) => w.authorizeFulfillment(channelId, tlc.payment_hash, preimage));
        } else if (action.kind === "approve_refund") {
          await this.call((w) => w.authorizeCancellation(channelId, tlc.payment_hash)).catch(() => undefined);
        }
      }
    }
    const action = onSignerRefusal(message, { preimage: null });
    if (action.kind === "refuse_unauthorized_incoming") {
      // A payment on one of our pool hashes: authorize it only if it matches the server's request.
      for (const tlc of pending.filter((t) => t.status.Inbound && this.preimages.has(t.payment_hash) && !this.toCollect.has(t.payment_hash))) {
        const terms = await this.api.requestTerms(tlc.payment_hash).catch(() => null);
        if (!terms || BigInt(terms.amount) !== BigInt(tlc.amount)) continue; // refused below as unauthorized
        const now = Date.now();
        await this.call((w) => w.authorizeInvoice(channelId, JSON.stringify({
          payment_hash: tlc.payment_hash, hash_algorithm: "ckb_hash", inbound: true, amount: Number(BigInt(tlc.amount)),
          expires_at_ms: now + 600_000, min_tlc_expiry_delta_ms: 3_600_000, max_tlc_expiry_ms: lockTimes({ kind: "instant", nowMs: now }).payeeMaxTlcExpiryMs,
        }), this.preimages.get(tlc.payment_hash) as string));
        this.toCollect.add(tlc.payment_hash);
      }
      for (const tlc of pending.filter((t) => t.status.Inbound && !this.preimages.has(t.payment_hash))) {
        const now = Date.now();
        if (this.held.has(tlc.payment_hash)) continue;
        // A group-order hold on the fan's own hash: keep it, if it is exactly what the server recorded.
        const terms = await this.api.requestTerms(tlc.payment_hash).catch(() => null);
        const deadlineMs = terms?.kind === "hold" ? terms.deadlineMs : undefined;
        if (terms && deadlineMs && BigInt(terms.amount) === BigInt(tlc.amount)) {
          await this.call((w) => w.authorizeHoldInvoice(channelId, JSON.stringify({
            payment_hash: tlc.payment_hash, hash_algorithm: terms.hashAlgorithm ?? "sha256", inbound: true, amount: Number(BigInt(tlc.amount)),
            expires_at_ms: now + 600_000, min_tlc_expiry_delta_ms: 1, max_tlc_expiry_ms: lockTimes({ kind: "hold", nowMs: now, deadlineMs }).payeeMaxTlcExpiryMs,
          })));
          this.held.add(tlc.payment_hash);
          continue;
        }
        await this.call((w) => w.authorizeHoldInvoice(channelId, JSON.stringify({
          payment_hash: tlc.payment_hash, hash_algorithm: "ckb_hash", inbound: true, amount: Number(BigInt(tlc.amount)),
          expires_at_ms: now + 600_000, min_tlc_expiry_delta_ms: 1, max_tlc_expiry_ms: now + 15 * 86_400_000,
        })));
        this.refuseAfterCommit.add(tlc.payment_hash);
      }
    } else if (action.kind === "stop") {
      throw new Error(action.reason);
    }
  }

  private readonly refuseAfterCommit = new Set<string>();
  /** Group-order holds this pocket accepted; they wait until settled or cancelled. */
  private readonly held = new Set<string>();

  /** After an unauthorized incoming TLC is committed, refund it (order matters: T-12). */
  private async refundRefused(): Promise<void> {
    const channelId = this.requireChannel();
    for (const hash of [...this.refuseAfterCommit]) {
      const inv = (await this.api.tenant("get_invoice", [{ payment_hash: hash }], this.token()).catch(() => null)) as { status?: string } | null;
      if (inv?.status === "Received") {
        this.refuseAfterCommit.delete(hash);
        await this.call((w) => w.authorizeCancellation(channelId, hash));
        await this.api.tenant("cancel_invoice", [{ payment_hash: hash }], this.token());
      }
    }
  }

  /** Release the secret for authorized pool payments that have arrived (instant sales). */
  private async collectArrived(): Promise<void> {
    for (const hash of [...this.toCollect]) {
      const inv = (await this.api.tenant("get_invoice", [{ payment_hash: hash }], this.token()).catch(() => null)) as { status?: string } | null;
      if (inv?.status === "Received") {
        await this.collect(hash);
        this.toCollect.delete(hash);
        await this.settle(async () => !(await this.channel())?.pending_tlcs?.some((t) => t.payment_hash === hash), 60_000);
      } else if (inv?.status === "Paid" || inv?.status === "Cancelled" || inv?.status === "Expired") {
        this.toCollect.delete(hash);
        this.preimages.delete(hash);
        await this.persist();
      }
    }
  }

  /** The creator's background loop: sign, collect, keep the pool full. Stops when `stop()` is true. */
  async serve(stop: () => boolean): Promise<void> {
    let nextPoolCheck = 0;
    let activeUntil = 0;
    while (!stop()) {
      let sent = false;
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

  async channel(): Promise<(ChannelView & { channel_id: string; state?: { state_name?: string } }) | null> {
    const res = (await this.api.tenant("list_channels", [{ pubkey: this.config.lspNodeId, include_closed: true }], this.token())) as { channels: Array<ChannelView & { channel_id: string }> };
    return res.channels.find((c) => c.channel_id === this.channelId) ?? null;
  }

  async balance(): Promise<DisplayedBalance | null> {
    const c = await this.channel();
    return c ? displayedBalance(c) : null;
  }

  /** Where taken-out money goes: the lock script the money came from. */
  async exitScript(): Promise<{ code_hash: string; hash_type: string; args: string } | null> {
    const raw = await this.meta.get(utf8("exit"));
    return raw ? (JSON.parse(fromUtf8(raw)) as { local: { code_hash: string; hash_type: string; args: string } }).local : null;
  }

  /** What Fiber keeps aside from this pocket's funding (see channelReserve), or null if unknown. */
  async reserve(): Promise<bigint | null> {
    if (!this.channelId) return null;
    const [funding, ch] = await Promise.all([this.meta.get(utf8(`funding:${this.channelId}`)), this.channel()]);
    return ch ? channelReserve(funding ? BigInt(fromUtf8(funding)) : null, ch) : null;
  }

  /** Is this pocket's channel closed (money taken out), so a new pocket must be set up to pay again? */
  async isClosed(): Promise<boolean> {
    const name = (await this.channel())?.state?.state_name;
    return name === "Closed" || name === "ShuttingDown";
  }

  /**
   * Take everything out (T-11): co-sign a cooperative close that pays the whole balance to the
   * address the money came from, less this side's share of the network fee. Refused while any
   * payment is still in the channel, because held money must finish first.
   */
  async takeOut(feeRatePerKb = TAKE_OUT_FEE_RATE): Promise<{ closeFee: bigint }> {
    const channelId = this.requireChannel();
    const exitRaw = await this.meta.get(utf8("exit"));
    if (!exitRaw) throw new Error("This pocket does not know where to send its money. Use your recovery kit to take it out.");
    const exit = JSON.parse(fromUtf8(exitRaw)) as { channelId: string; local: unknown; remote: unknown };
    if (exit.channelId !== channelId) throw new Error("This pocket's exit record is for another channel");
    const ch = await this.channel();
    if (ch?.state?.state_name !== "ChannelReady") throw new Error("This pocket is not open, so there is nothing to take out");
    if (ch.pending_tlcs?.length) throw new TakeOutBlocked();
    const fee = JSON.parse(await this.call((w) => w.authorizeClose(channelId, JSON.stringify(exit.local), JSON.stringify(exit.remote), feeRatePerKb, 0))) as { local_fee_share: number };
    await this.saveKit();
    await this.api.tenant("shutdown_channel", [{ channel_id: channelId, close_script: exit.local, force: false }], this.token());
    const closed = await this.settle(async () => (await this.channel())?.state?.state_name === "Closed", 300_000);
    if (!closed) throw new Error("The hub has not finished closing yet. Your money is safe; check again in a few minutes.");
    return { closeFee: BigInt(fee.local_fee_share) };
  }

  /**
   * The channel scripts and epoch length this pocket verifies the hub's opening against. On testnet
   * they are pinned here, from Fiber's own testnet deployment, never taken from Tsunagu's server. On
   * the dev chain they come from the locally deployed contract binaries (Data2 hashes).
   */
  private async openingNetwork(): Promise<string> {
    if (this.config.chain === "testnet") {
      return JSON.stringify({
        funding_lock: ccc.hexFrom(ccc.Script.from(FIBER_TESTNET.fundingLock).toBytes()),
        commitment_lock: ccc.hexFrom(ccc.Script.from(FIBER_TESTNET.commitmentLock).toBytes()),
        commitment_cell_deps: 2,
        epoch_duration_ms: FIBER_TESTNET.epochDurationMs,
        minimum_shutdown_fee: MINIMUM_SHUTDOWN_FEE,
      });
    }
    const { fundingLock, commitmentLock } = await this.api.contracts();
    return this.wasm.TsunaguWallet.openingNetworkJson(fundingLock, commitmentLock, false, DEV_EPOCH_MS, MINIMUM_SHUTDOWN_FEE);
  }

  /** Open the pocket's channel with the hub, funded by `sign` (the user's wallet). */
  async openChannel(opts: { fundingShannons: bigint; shutdownScript: unknown; fundingLockScript: unknown; fundingLockScriptCellDeps?: unknown[]; fundingFeeRate?: bigint; sign: FundingSigner }): Promise<void> {
    // Below this the hub never answers: Fiber sets ~100 CKB aside and auto-accepts only openings
    // that bring at least 100 CKB after that, so a smaller one waits in NegotiatingFunding forever.
    if (opts.fundingShannons < MIN_POCKET_FUNDING_SHANNONS) {
      throw new Error(`A pocket needs at least ${MIN_POCKET_FUNDING_SHANNONS / 100_000_000n} CKB to open. Nothing was taken.`);
    }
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
    await this.meta.put(utf8("exit"), utf8(JSON.stringify({ channelId: opened.channel_id, local: opts.shutdownScript, remote })));
    await this.saveKit(); // so the backup knows the channel and where its money goes from the start
    await this.meta.put(utf8(`funding:${opened.channel_id}`), utf8(opts.fundingShannons.toString()));
    await this.persist();
    // Lock funds only after the pocket holds a verified way out (SDK checklist item 1).
    const exitReady = await this.settle(async () => {
      const e = JSON.parse(await this.call((w) => w.openingExitVerified(opened.channel_id))) as { has_verified_opening_exit: boolean; local_complete: boolean; remote_record: boolean };
      return e.has_verified_opening_exit && e.local_complete && e.remote_record;
    }, 60_000);
    if (!exitReady) throw new Error("The hub did not complete the opening exchange in time");
    const signed = (await opts.sign(opened.unsigned_funding_tx)) as { signed_funding_tx: unknown };
    await this.api.tenant("submit_signed_funding_tx", [{ channel_id: opened.channel_id, signed_funding_tx: signed.signed_funding_tx }], this.token());
  }

  /** Create a payment request for this pocket (an instant sale). Returns the invoice. */
  async request(amount: bigint, description: string): Promise<{ invoice: string; paymentHash: string }> {
    const channelId = this.requireChannel();
    const preimage = randomSecret();
    const paymentHash = this.wasm.TsunaguWallet.paymentHash(preimage);
    const now = Date.now();
    const lt = lockTimes({ kind: "instant", nowMs: now });
    const inv = (await this.api.tenant("new_invoice", [{
      amount: hex(amount), currency: this.config.chain === "testnet" ? "Fibt" : "Fibd", description, expiry: "0xe10", allow_trampoline_routing: true,
      final_expiry_delta: "0x5265c00", payment_hash: paymentHash, hash_algorithm: "ckb_hash",
    }], this.token())) as { invoice_address: string };
    await this.call((w) => w.authorizeInvoice(channelId, JSON.stringify({
      payment_hash: paymentHash, hash_algorithm: "ckb_hash", inbound: true, amount: Number(amount),
      expires_at_ms: now + 3_600_000, min_tlc_expiry_delta_ms: 82_800_000, max_tlc_expiry_ms: lt.payeeMaxTlcExpiryMs,
    }), preimage));
    this.preimages.set(paymentHash, preimage);
    await this.persist();
    return { invoice: inv.invoice_address, paymentHash };
  }

  /** Release the secret for a request whose payment has arrived (Received). */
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
   */
  /**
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
            this.preimages.set(h.paymentHash, preimage);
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
    // Sign until every settled hold has left the channel, so both balances are final. Each takes
    // its own signing rounds, so the limit grows with the number of holds (30 holds took over
    // the 2 minutes once allowed, leaving 29 unfinished until the pocket next opened).
    const settled = new Set(out.filter((o) => o.outcome === "settled").map((o) => o.paymentHash));
    await this.settle(async () => !(await this.channel())?.pending_tlcs?.some((t) => settled.has(t.payment_hash)), SETTLE_BASE_MS + SETTLE_PER_HOLD_MS * settled.size);
    return out;
  }

  /** Give a held payment back to its fan (deadline missed, order closed, or a bad pledge). */
  async cancelHold(paymentHash: string): Promise<void> {
    const channelId = this.requireChannel();
    await this.call((w) => w.authorizeCancellation(channelId, paymentHash)).catch(() => undefined);
    await this.api.tenant("cancel_invoice", [{ payment_hash: paymentHash }], this.token());
    this.held.delete(paymentHash);
    await this.settle(async () => !(await this.channel())?.pending_tlcs?.some((t) => t.payment_hash === paymentHash), 60_000);
  }

  async collect(paymentHash: string): Promise<void> {
    const channelId = this.requireChannel();
    const preimage = this.preimages.get(paymentHash);
    if (!preimage) throw new Error("This pocket did not create that request");
    await this.call((w) => w.authorizePreimageRelease(channelId, paymentHash, preimage, Date.now()));
    await this.api.tenant("settle_invoice", [{ payment_hash: paymentHash, payment_preimage: preimage }], this.token());
  }

  /** Pay a request. `listedPrice` is what the payer pays in total; the fee is the hub's (T-15). */
  /**
   * Pay an invoice. "Pending" means the money left this pocket but the payee has not accepted it
   * yet (for example, the creator is offline and the hub holds it). It then either completes or
   * comes back by itself; `follow()` keeps signing until it does.
   */
  async pay(invoice: string, paymentHash: string, listedPrice: bigint, hold?: { deadlineMs: number; hashAlgorithm: "sha256" | "ckb_hash"; finalExpiryDeltaMs?: number }, waitMs = PAY_WAIT_MS): Promise<PayOutcome> {
    const channelId = this.requireChannel();
    const { fee, payeeAmount, maxFeeRatePerThousand } = platformFee(listedPrice, this.config.platformFeeBasisPoints);
    const now = Date.now();
    const lt = hold
      ? lockTimes({ kind: "hold", nowMs: now, deadlineMs: hold.deadlineMs, ...(hold.finalExpiryDeltaMs ? { finalExpiryDeltaMs: hold.finalExpiryDeltaMs } : {}) })
      : lockTimes({ kind: "instant", nowMs: now });
    await this.call((w) => w.authorizePayment(channelId, JSON.stringify({
      payment_hash: paymentHash, hash_algorithm: hold?.hashAlgorithm ?? "ckb_hash", inbound: false, amount: Number(payeeAmount + fee),
      expires_at_ms: now + 3_600_000, min_tlc_expiry_delta_ms: 3_600_000, max_tlc_expiry_ms: now + 15 * 86_400_000,
    })));
    await this.api.tenant("send_payment", [{
      invoice, max_fee_amount: hex(fee), max_fee_rate: hex(maxFeeRatePerThousand > 5n ? maxFeeRatePerThousand : 5n),
      trampoline_hops: [this.config.lspNodeId], tlc_expiry_limit: hex(BigInt(lt.payerTlcExpiryLimitMs)),
    }], this.token());
    return this.follow(paymentHash, waitMs);
  }

  /** Keep signing for an outgoing payment until it is final or `waitMs` passes. */
  async follow(paymentHash: string, waitMs: number): Promise<PayOutcome> {
    let status: PayOutcome = "Pending";
    await this.settle(async () => {
      const p = (await this.api.tenant("get_payment", [{ payment_hash: paymentHash }], this.token())) as { status: string };
      if (p.status === "Success" || p.status === "Failed") status = p.status;
      return status !== "Pending";
    }, waitMs);
    if (status === "Pending") return status;
    // Keep signing until the channel no longer carries this payment: the hub needs our last
    // signatures to fold it into both balances, and the user may leave the page right after.
    await this.settle(async () => !(await this.channel())?.pending_tlcs?.some((t) => t.payment_hash === paymentHash), 60_000);
    return status;
  }
}

const utf8 = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromUtf8 = (h: string) => new TextDecoder().decode(Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16)));
