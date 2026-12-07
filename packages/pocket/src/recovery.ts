/**
 * Lost phone (ADR-14): a new device holding only the user's passkey brings the old pocket's money
 * back to the user's own CKB address, from its CKB channel and its token channel alike.
 *
 * 1. Download the encrypted recovery kit and open it with the passkey's PRF key.
 * 2. Restore it in recovery-only mode: it refuses every channel signature (so an old phone that is
 *    still alive can never be double-signed against) and can only sign on-chain settlement.
 * 3. The server re-registers the same tenant (new token) and has the hub force-close each channel.
 * 4. After the network's safety wait, the hub's watchtower asks for each settlement signature; the
 *    kit signs it, paying the pocket's share to the exit address recorded when that channel opened.
 *    Settlements that cannot pay their own fee (a timed-out payment, a token payout short of CKB)
 *    are paid from the pocket's fee reserve, whose key the kit's root also derives.
 *
 * Proven step by step in the T-17 spike (testnet/wsl/t17.js); this is the product version.
 */
import { openKit, type SealedKit } from "./kit.js";
import { FIBER_TESTNET } from "./runtime.js";
import { normalizeScript, sighashDep, TESTNET_SIGHASH_DEP, tokenBalanceAt, trustedAssetsJson, type PocketAsset, type Script } from "./assets.js";

export type { Script } from "./assets.js";

/** The parts of the WASM wallet recovery uses. */
export interface RecoveryWallet {
  isRecoveryOnly(): boolean;
  tenantId(): string;
  tenantToken(): string | undefined;
  beginRegistration(lspNodeId: string, nowMs: number): string;
  finishRegistration(resultJson: string): void;
  signWatchtower(channelId: string, statusJson: string, destinationJson: string, maxFee: number): Promise<string>;
  /** The fee reserve's lock (JSON script); optional so an older build still recovers CKB. */
  reserveLockJson?(): string;
  sweepReserve?(destinationJson: string, sighashDepJson: string, feeRate: number): Promise<string>;
}

export interface RecoveryWasm {
  TsunaguWallet: { restoreForRecovery(kitJson: string): Promise<RecoveryWallet> };
  /** Dev chain: pins the channel contracts from genesis, checked against the wallet's copies. */
  configureChain(auth: Uint8Array, fundingLock: Uint8Array, commitmentLock: Uint8Array): Promise<unknown>;
  /** Testnet: pins deployed contract cells, each checked live on chain against its expected hash. */
  configureDeployed(fundingDepsJson: string, settlementDepsJson: string): Promise<unknown>;
  /** Pins each token's contract cells, checked live on chain (token channels only). */
  configureAssets?(assetsJson: string): Promise<unknown>;
}

/**
 * Fiber's testnet deployment (fiber-scripts deployment/testnet, as the hub's config names it): the
 * two locks are type-id contracts, found by their type-id args; ckb_auth is pinned by out point and
 * code hash (read from testnet on 6 Dec, 150,904 bytes).
 */
export const FIBER_TESTNET_DEPLOYMENT = {
  fundingLockTypeIdArgs: "0x3cb7c0304fe53f75bb5727e2484d0beae4bd99d979813c6fc97c3cca569f10f6",
  commitmentLockTypeIdArgs: "0xf7e458887495cf70dd30d1543cad47dc1dfe9d874177bf19291e4db478d5751b",
  auth: { tx_hash: "0x12c569a258dd9c5bd99f632bb8314b1263b90921ba31496467580d6b79dd14a7", index: 0, data_hash: "0x24cbc0576afd0bb1e73871363d4724d5a09f428c16090a0f2cb71de6a4221372" },
} as const;
const TYPE_ID_CODE_HASH = "0x00000000000000000000000000000000000000000000000000545950455f4944";

/** The live cell of a type-id contract, so its out point can be pinned (and verified in WASM). */
async function typeIdCell(ckb: RecoveryApi["ckb"], args: string): Promise<{ tx_hash: string; index: number }> {
  const res = (await ckb("get_cells", [{ script: { code_hash: TYPE_ID_CODE_HASH, hash_type: "type", args }, script_type: "type" }, "asc", "0x2"])) as { objects: Array<{ out_point: { tx_hash: string; index: string } }> };
  const only = res.objects.length === 1 ? res.objects[0] : undefined;
  if (!only) throw new Error("The network's channel contract couldn't be found; try again later.");
  const op = only.out_point;
  return { tx_hash: op.tx_hash, index: Number(op.index) };
}

/**
 * Funding and settlement dep lists for configureDeployed, on testnet. The settlement list ends with
 * the sighash dep group, which the fee reserve's lock needs when the reserve pays a settlement.
 */
export async function testnetDeps(ckb: RecoveryApi["ckb"]): Promise<{ funding: unknown[]; settlement: unknown[] }> {
  const d = FIBER_TESTNET_DEPLOYMENT;
  const [funding, commitment] = await Promise.all([typeIdCell(ckb, d.fundingLockTypeIdArgs), typeIdCell(ckb, d.commitmentLockTypeIdArgs)]);
  const auth = { ...d.auth, dep_type: 0 };
  const sighash = { tx_hash: TESTNET_SIGHASH_DEP.out_point.tx_hash, index: 0, dep_type: 1 };
  return {
    funding: [{ ...funding, dep_type: 0, type_hash: FIBER_TESTNET.fundingLock.codeHash }, auth],
    settlement: [{ ...commitment, dep_type: 0, type_hash: FIBER_TESTNET.commitmentLock.codeHash }, auth, sighash],
  };
}

/** One channel the kit can recover: where its money goes and what it holds (null = CKB). */
export interface RecoveryChannel {
  readonly channelId: string;
  readonly destination: Script;
  readonly asset: PocketAsset | null;
}

/** Where each channel's recovery stands, as the server recorded it when the recovery began. */
export interface RecoveryChannelStart {
  channelId: string;
  /** The pocket's own balance in the channel, in the channel's units (shannons or token units). */
  balance: string;
  /**
   * What the destination held when recovery began, in the channel's units: for a CKB channel of a
   * pocket that also has a token channel, its plain CKB only (cells without a type script), so the
   * token payout's cell does not count as CKB arriving; for a token channel, its token amount.
   */
  baseline: string;
  held?: string;
  heldUntil?: number;
}

/** What the server answers when it (re)registers the restored tenant and closes the channels. */
export interface RecoveryStart {
  registration: unknown;
  /** The CKB channel's own balance when recovery began, in shannons. */
  balance: string;
  /** The destination's on-chain capacity when recovery began, in shannons. */
  baseline: string;
  /** When the channel was closed on chain (ms). */
  closedAt: number;
  /** Money the pocket had sent into holds, in shannons, and when the last of them expires (ms). */
  held: string;
  heldUntil: number;
  /** Every channel being recovered. Required when the kit holds a token channel. */
  channels?: RecoveryChannelStart[];
}

export interface RecoveryApi {
  tenant(method: string, params: unknown[], token: string): Promise<unknown>;
  ckb(method: string, params: unknown[]): Promise<unknown>;
  kit(): Promise<SealedKit>;
  /** Dev chain only: the genesis contract binaries the wallet checks the chain against. */
  contracts(): Promise<{ auth: Uint8Array; fundingLock: Uint8Array; commitmentLock: Uint8Array }>;
  /**
   * Register the restored tenant and force-close (once); repeat calls only re-register. `channels`
   * lists every channel in the kit (CKB first), each with its destination and token.
   */
  start(request: { registration: unknown; channelId: string; destination: Script; channels: Array<{ channelId: string; destination: Script; udtTypeScript: Script | null }> }): Promise<RecoveryStart>;
  /**
   * Ask the server where one channel stands, read from the chain (ADR-35). `closed` once Fiber's
   * settlement of it is complete on chain, so nothing more can need this device's signature;
   * `arrived` is what that settlement has paid the destination so far (null when the server can't
   * say); `short` when it finished paying less than the channel's free balance.
   */
  finish(channelId: string): Promise<RecoveryFinish>;
  /** Send a fully signed transaction (the fee reserve's return). Optional. */
  sendTransaction?(tx: unknown): Promise<string>;
}

export interface RecoveryFinish {
  readonly closed: boolean;
  readonly arrived: bigint | null;
  readonly short: boolean;
}

/** The settlement fee the kit will pay at most, in shannons (0.002 CKB). */
export const RECOVERY_MAX_FEE = 200_000;

export class KitTooOldError extends Error {
  constructor() {
    super("This backup was made before recovery to a new phone was possible. Open Tsunagu on your old phone to take your money out.");
  }
}

type KitExit = { channelId?: string; local?: Script; asset?: PocketAsset } | null;

/**
 * The kit's contents: v3 lists every channel with its exit and asset; v2 carries the CKB channel
 * and its exit; v1 (older) carried neither. `channelId` and `destination` name the CKB channel
 * when there is one, else the first channel.
 */
export function parseKitPayload(plain: string): { kit: string; channelId: string; destination: Script; channels: RecoveryChannel[] } {
  const outer = JSON.parse(plain) as { v?: number; kit?: string; exit?: KitExit; exits?: KitExit[] };
  if ((outer.v !== 2 && outer.v !== 3) || typeof outer.kit !== "string") throw new KitTooOldError();
  const exits = outer.v === 3 ? (outer.exits ?? []) : [outer.exit ?? null];
  const channels: RecoveryChannel[] = [];
  for (const e of exits) {
    if (!e?.channelId || !e.local?.code_hash) continue;
    channels.push({ channelId: e.channelId, destination: e.local, asset: e.asset ?? null });
  }
  channels.sort((a, b) => Number(!!a.asset) - Number(!!b.asset));
  const primary = channels[0];
  if (!primary) throw new Error("This backup has no pocket to recover yet: nothing was ever put in it.");
  return { kit: outer.kit, channelId: primary.channelId, destination: primary.destination, channels };
}

export interface ChannelProgress {
  readonly channelId: string;
  /** null for the CKB channel. */
  readonly asset: PocketAsset | null;
  /** Arrived at the user's address so far, in the channel's units. */
  readonly received: bigint;
  readonly balance: bigint;
  /** Its settlement is complete on chain (the server read it): nothing more will come or need signing. */
  readonly done: boolean;
  /** Done with less than its free balance at the user's address. */
  readonly short: boolean;
  /**
   * Set when the network asked for a settlement the kit could not pay for: the fee reserve is
   * missing or too small (the reason says which). Topping the reserve up lets the next round sign.
   */
  readonly needsFeeReserve: string | null;
  /** Sent from this channel into holds when the phone was lost, in its units: back unless paid. */
  readonly held: bigint;
}

export interface RecoveryProgress {
  /** Arrived at the user's address so far from the CKB channel, in shannons. */
  received: bigint;
  balance: bigint;
  /** Sent into holds when the phone was lost: back after `heldUntil` unless the hold was paid. */
  held: bigint;
  heldUntil: number;
  /** Every channel finished and the server agrees. */
  done: boolean;
  /** A settlement signature was sent this round. */
  signed: boolean;
  /** Each channel, CKB first. */
  channels: ChannelProgress[];
}

interface Tracked extends RecoveryChannel {
  readonly balance: bigint;
  readonly baseline: bigint;
  readonly held: bigint;
  finished: boolean;
  short: boolean;
  /** What the settlement paid, as the server last read it from the chain. */
  settled: bigint | null;
}

export class RecoveryPocket {
  private constructor(
    private readonly wallet: RecoveryWallet,
    private readonly api: RecoveryApi,
    readonly channelId: string,
    readonly destination: Script,
    readonly balance: bigint,
    readonly closedAt: number,
    readonly held: bigint,
    readonly heldUntil: number,
    private readonly tracked: Tracked[],
    /** With a token channel, CKB arrivals count plain cells only (see RecoveryChannelStart). */
    private readonly plainCkbOnly: boolean,
    private readonly chain: "dev" | "testnet",
  ) {}

  /** Open the kit, restore it recovery-only, and have the server close the channels (or resume). */
  static async begin(wasm: RecoveryWasm, api: RecoveryApi, kitKey: CryptoKey, lspNodeId: string, chain: "dev" | "testnet"): Promise<RecoveryPocket> {
    const plain = await openKit(await api.kit(), kitKey);
    const { kit, channelId, destination, channels } = parseKitPayload(plain);
    const wallet = await wasm.TsunaguWallet.restoreForRecovery(kit);
    if (!wallet.isRecoveryOnly()) throw new Error("The restored backup is not in recovery-only mode; stopping.");
    if (chain === "dev") {
      const contracts = await api.contracts();
      await wasm.configureChain(contracts.auth, contracts.fundingLock, contracts.commitmentLock);
    } else {
      const deps = await testnetDeps((m, p) => api.ckb(m, p));
      await wasm.configureDeployed(JSON.stringify(deps.funding), JSON.stringify(deps.settlement));
    }
    const assets = channels.map((c) => c.asset).filter((a): a is PocketAsset => !!a);
    if (assets.length) {
      if (!wasm.configureAssets) throw new Error("This app version can't recover a token pocket yet. Your money is safe; update and try again.");
      await wasm.configureAssets(await trustedAssetsJson(assets, (m, p) => api.ckb(m, p)));
    }
    const start = await api.start({
      registration: JSON.parse(wallet.beginRegistration(lspNodeId, Date.now())), channelId, destination,
      channels: channels.map((c) => ({ channelId: c.channelId, destination: c.destination, udtTypeScript: c.asset ? normalizeScript(c.asset.typeScript) : null })),
    });
    wallet.finishRegistration(JSON.stringify(start.registration));
    const tracked: Tracked[] = channels.map((c) => {
      if (!assets.length) return { ...c, balance: BigInt(start.balance), baseline: BigInt(start.baseline), held: BigInt(start.held ?? "0"), finished: false, short: false, settled: null };
      const s = start.channels?.find((x) => x.channelId === c.channelId);
      if (!s) throw new Error("The server can't recover a token pocket yet. Nothing changed; your money is safe.");
      return { ...c, balance: BigInt(s.balance), baseline: BigInt(s.baseline), held: BigInt(s.held ?? (c.asset ? "0" : start.held ?? "0")), finished: false, short: false, settled: null };
    });
    const ckb = tracked.find((t) => !t.asset);
    // Everything is released once the last hold of any channel runs out.
    const heldUntil = Math.max(start.heldUntil ?? 0, ...(start.channels ?? []).map((x) => x.heldUntil ?? 0));
    return new RecoveryPocket(wallet, api, channelId, destination, ckb?.balance ?? 0n, start.closedAt,
      ckb?.held ?? BigInt(start.held ?? "0"), heldUntil, tracked, assets.length > 0, chain);
  }

  private token(): string {
    const t = this.wallet.tenantToken();
    if (!t) throw new Error("The restored pocket is not registered with the hub");
    return t;
  }

  /** What the destination holds now, in the channel's units. */
  private async holding(c: RecoveryChannel): Promise<bigint | null> {
    if (c.asset) return tokenBalanceAt(c.destination, c.asset, (m, p) => this.api.ckb(m, p));
    const filter = this.plainCkbOnly ? { filter: { script_len_range: ["0x0", "0x1"] } } : {};
    const res = (await this.api.ckb("get_cells_capacity", [{ script: c.destination, script_type: "lock", ...filter }])) as { capacity: string } | null;
    return res ? BigInt(res.capacity) : null;
  }

  /**
   * What has arrived from this channel: the server's read of the settlement's own payments when it
   * has one (exact), else how much the user's address grew since recovery began.
   */
  private async arrivedAt(c: Tracked): Promise<bigint> {
    if (c.settled !== null) return c.settled;
    const now = (await this.holding(c)) ?? c.baseline;
    return now > c.baseline ? now - c.baseline : 0n;
  }

  /** How much has arrived at the user's address from the CKB channel since recovery began. */
  async received(): Promise<bigint> {
    const ckb = this.tracked.find((t) => !t.asset);
    return ckb ? this.arrivedAt(ckb) : 0n;
  }

  /**
   * One round: answer the watchtower for each channel if it asks for a settlement signature, then
   * ask the server where that channel's settlement stands on chain. Safe to call repeatedly; before
   * the safety wait ends the watchtower is idle. A channel counts as done only when the server reads
   * its settlement complete (ADR-35): until then a later step (the pocket's reserve, a hold that
   * came back) may still need this device's signature, so the device keeps answering.
   */
  async step(): Promise<RecoveryProgress> {
    let signed = false;
    const channels: ChannelProgress[] = [];
    for (const c of this.tracked) {
      let needsFeeReserve: string | null = null;
      if (!c.finished) {
        const status = await this.api.tenant("get_watchtower_signing_status", [{ channel_id: c.channelId }], this.token()).catch(() => null);
        if (status) {
          const r = JSON.parse(await this.wallet.signWatchtower(c.channelId, JSON.stringify(status), JSON.stringify(c.destination), RECOVERY_MAX_FEE)) as { outcome: string; params?: unknown; reason?: string };
          if (r.outcome === "needs_fee_input") needsFeeReserve = r.reason ?? "the fee reserve is empty";
          if (r.outcome === "submit" && r.params) {
            await this.api.tenant("submit_watchtower_signature", [r.params], this.token());
            signed = true;
          }
        }
        const read = await this.api.finish(c.channelId).catch(() => null);
        if (read) {
          if (read.arrived !== null) c.settled = read.arrived;
          c.finished = read.closed;
          c.short = read.closed && read.short;
        }
      }
      const received = await this.arrivedAt(c);
      channels.push({ channelId: c.channelId, asset: c.asset, received, balance: c.balance, done: c.finished, short: c.short, needsFeeReserve, held: c.held });
    }
    const ckb = channels.find((c) => !c.asset);
    return {
      received: ckb?.received ?? 0n, balance: this.balance, held: this.held, heldUntil: this.heldUntil,
      done: channels.every((c) => c.done), signed, channels,
    };
  }

  /** The old pocket's fee reserve lock, to top it up from the user's wallet; null on an older build. */
  feeReserveLock(): Script | null {
    return this.wallet.reserveLockJson ? (JSON.parse(this.wallet.reserveLockJson()) as Script) : null;
  }

  /** Plain CKB in the old pocket's fee reserve, in shannons. */
  async feeReserve(): Promise<bigint> {
    if (!this.wallet.reserveLockJson) return 0n;
    const lock = JSON.parse(this.wallet.reserveLockJson()) as Script;
    const res = (await this.api.ckb("get_cells_capacity", [{ script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] } }])) as { capacity: string } | null;
    return res ? BigInt(res.capacity) : 0n;
  }

  /**
   * Once every channel is recovered, send what is left of the fee reserve to the user's address.
   * Resolves to null when there is nothing to send. Needs `api.sendTransaction`.
   */
  async returnReserve(feeRatePerKb = 1000): Promise<{ amount: bigint; txHash: string } | null> {
    if (!this.tracked.every((c) => c.finished)) throw new Error("The fee reserve is returned after every pocket's money has arrived");
    if (!this.wallet.sweepReserve || !this.api.sendTransaction) throw new Error("This app version can't send the fee reserve back yet. It stays safe.");
    const dep = await sighashDep(this.chain, (m, p) => this.api.ckb(m, p));
    const r = JSON.parse(await this.wallet.sweepReserve(JSON.stringify(this.destination), JSON.stringify(dep), feeRatePerKb)) as { outcome: string; transaction?: unknown; amount?: number };
    if (r.outcome !== "signed" || !r.transaction) return null;
    return { amount: BigInt(r.amount ?? 0), txHash: await this.api.sendTransaction(r.transaction) };
  }
}
