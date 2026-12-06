/**
 * Lost phone (ADR-14): a new device holding only the user's passkey brings the old pocket's money
 * back to the user's own CKB address.
 *
 * 1. Download the encrypted recovery kit and open it with the passkey's PRF key.
 * 2. Restore it in recovery-only mode: it refuses every channel signature (so an old phone that is
 *    still alive can never be double-signed against) and can only sign on-chain settlement.
 * 3. The server re-registers the same tenant (new token) and has the hub force-close the channel.
 * 4. After the network's safety wait, the hub's watchtower asks for the settlement signature; the
 *    kit signs it, paying the pocket's share to the exit address recorded when the pocket opened.
 *
 * Proven step by step in the T-17 spike (testnet/wsl/t17.js); this is the product version.
 */
import { openKit, type SealedKit } from "./kit.js";
import { FIBER_TESTNET } from "./runtime.js";

/** The parts of the WASM wallet recovery uses. */
export interface RecoveryWallet {
  isRecoveryOnly(): boolean;
  tenantId(): string;
  tenantToken(): string | undefined;
  beginRegistration(lspNodeId: string, nowMs: number): string;
  finishRegistration(resultJson: string): void;
  signWatchtower(channelId: string, statusJson: string, destinationJson: string, maxFee: number): Promise<string>;
}

export interface RecoveryWasm {
  TsunaguWallet: { restoreForRecovery(kitJson: string): Promise<RecoveryWallet> };
  /** Dev chain: pins the channel contracts from genesis, checked against the wallet's copies. */
  configureChain(auth: Uint8Array, fundingLock: Uint8Array, commitmentLock: Uint8Array): Promise<unknown>;
  /** Testnet: pins deployed contract cells, each checked live on chain against its expected hash. */
  configureDeployed(fundingDepsJson: string, settlementDepsJson: string): Promise<unknown>;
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

/** Funding and settlement dep lists for configureDeployed, on testnet. */
export async function testnetDeps(ckb: RecoveryApi["ckb"]): Promise<{ funding: unknown[]; settlement: unknown[] }> {
  const d = FIBER_TESTNET_DEPLOYMENT;
  const [funding, commitment] = await Promise.all([typeIdCell(ckb, d.fundingLockTypeIdArgs), typeIdCell(ckb, d.commitmentLockTypeIdArgs)]);
  const auth = { ...d.auth, dep_type: 0 };
  return {
    funding: [{ ...funding, dep_type: 0, type_hash: FIBER_TESTNET.fundingLock.codeHash }, auth],
    settlement: [{ ...commitment, dep_type: 0, type_hash: FIBER_TESTNET.commitmentLock.codeHash }, auth],
  };
}

export interface Script { code_hash: string; hash_type: string; args: string }

/** What the server answers when it (re)registers the restored tenant and closes the channel. */
export interface RecoveryStart {
  registration: unknown;
  /** The pocket's own balance in the channel when recovery began, in shannons. */
  balance: string;
  /** The destination's on-chain capacity when recovery began, in shannons. */
  baseline: string;
  /** When the channel was closed on chain (ms). */
  closedAt: number;
  /** Money the pocket had sent into holds, in shannons, and when the last of them expires (ms). */
  held: string;
  heldUntil: number;
}

export interface RecoveryApi {
  tenant(method: string, params: unknown[], token: string): Promise<unknown>;
  ckb(method: string, params: unknown[]): Promise<unknown>;
  kit(): Promise<SealedKit>;
  /** Dev chain only: the genesis contract binaries the wallet checks the chain against. */
  contracts(): Promise<{ auth: Uint8Array; fundingLock: Uint8Array; commitmentLock: Uint8Array }>;
  /** Register the restored tenant and force-close (once); repeat calls only re-register. */
  start(request: { registration: unknown; channelId: string; destination: Script }): Promise<RecoveryStart>;
  /** Tell the server the money arrived; true once it agrees (it checks the chain) and closed the old pocket. */
  finish(channelId: string): Promise<boolean>;
}

/** The settlement fee the kit will pay at most, in shannons (0.002 CKB). */
export const RECOVERY_MAX_FEE = 200_000;
/** Settlement arrives less its own fee and rounding; anything within this counts as all of it. */
export const RECOVERY_FEE_ALLOWANCE = 1_000_000n;

export class KitTooOldError extends Error {
  constructor() {
    super("This backup was made before recovery to a new phone was possible. Open Tsunagu on your old phone to take your money out.");
  }
}

/** The kit's contents: v2 carries the channel and the exit address; v1 (older) did not. */
export function parseKitPayload(plain: string): { kit: string; channelId: string; destination: Script } {
  const outer = JSON.parse(plain) as { v?: number; kit?: string; exit?: { channelId?: string; local?: Script } | null };
  if (outer.v !== 2 || typeof outer.kit !== "string") throw new KitTooOldError();
  const exit = outer.exit;
  if (!exit?.channelId || !exit.local?.code_hash) throw new Error("This backup has no pocket to recover yet: nothing was ever put in it.");
  return { kit: outer.kit, channelId: exit.channelId, destination: exit.local };
}

export interface RecoveryProgress {
  /** Arrived at the user's address so far, in shannons. */
  received: bigint;
  balance: bigint;
  /** Sent into holds when the phone was lost: back after `heldUntil` unless the hold was paid. */
  held: bigint;
  heldUntil: number;
  done: boolean;
  /** A settlement signature was sent this round. */
  signed: boolean;
}

export class RecoveryPocket {
  private constructor(
    private readonly wallet: RecoveryWallet,
    private readonly api: RecoveryApi,
    readonly channelId: string,
    readonly destination: Script,
    readonly balance: bigint,
    private readonly baseline: bigint,
    readonly closedAt: number,
    readonly held: bigint,
    readonly heldUntil: number,
  ) {}

  /** Open the kit, restore it recovery-only, and have the server close the channel (or resume). */
  static async begin(wasm: RecoveryWasm, api: RecoveryApi, kitKey: CryptoKey, lspNodeId: string, chain: "dev" | "testnet"): Promise<RecoveryPocket> {
    const plain = await openKit(await api.kit(), kitKey);
    const { kit, channelId, destination } = parseKitPayload(plain);
    const wallet = await wasm.TsunaguWallet.restoreForRecovery(kit);
    if (!wallet.isRecoveryOnly()) throw new Error("The restored backup is not in recovery-only mode; stopping.");
    if (chain === "dev") {
      const contracts = await api.contracts();
      await wasm.configureChain(contracts.auth, contracts.fundingLock, contracts.commitmentLock);
    } else {
      const deps = await testnetDeps((m, p) => api.ckb(m, p));
      await wasm.configureDeployed(JSON.stringify(deps.funding), JSON.stringify(deps.settlement));
    }
    const start = await api.start({ registration: JSON.parse(wallet.beginRegistration(lspNodeId, Date.now())), channelId, destination });
    wallet.finishRegistration(JSON.stringify(start.registration));
    return new RecoveryPocket(wallet, api, channelId, destination, BigInt(start.balance), BigInt(start.baseline), start.closedAt, BigInt(start.held ?? "0"), start.heldUntil ?? 0);
  }

  private token(): string {
    const t = this.wallet.tenantToken();
    if (!t) throw new Error("The restored pocket is not registered with the hub");
    return t;
  }

  /** How much has arrived at the user's address since recovery began. */
  async received(): Promise<bigint> {
    const res = (await this.api.ckb("get_cells_capacity", [{ script: this.destination, script_type: "lock" }])) as { capacity: string } | null;
    const now = res ? BigInt(res.capacity) : this.baseline;
    return now > this.baseline ? now - this.baseline : 0n;
  }

  /**
   * One round: answer the watchtower if it asks for the settlement signature, then check the
   * user's address. Safe to call repeatedly; before the safety wait ends the watchtower is idle.
   */
  async step(): Promise<RecoveryProgress> {
    let signed = false;
    const status = await this.api.tenant("get_watchtower_signing_status", [{ channel_id: this.channelId }], this.token()).catch(() => null);
    if (status) {
      const r = JSON.parse(await this.wallet.signWatchtower(this.channelId, JSON.stringify(status), JSON.stringify(this.destination), RECOVERY_MAX_FEE)) as { outcome: string; params?: unknown };
      if (r.outcome === "submit" && r.params) {
        await this.api.tenant("submit_watchtower_signature", [r.params], this.token());
        signed = true;
      }
    }
    const received = await this.received();
    const arrived = this.balance > 0n ? received + RECOVERY_FEE_ALLOWANCE >= this.balance : true;
    // Done only when the server, reading the chain itself, agrees and has closed the old pocket.
    const done = arrived && (await this.api.finish(this.channelId).catch(() => false));
    return { received, balance: this.balance, held: this.held, heldUntil: this.heldUntil, done, signed };
  }
}
