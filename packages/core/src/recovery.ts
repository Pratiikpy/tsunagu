/**
 * Lost-phone recovery (ADR-14, ADR-35): when one recovered channel is finished, read from the chain.
 *
 * A force-closed Fiber channel pays out in steps. Its commitment transaction has one output, a cell
 * under the commitment lock; each settlement step spends that cell and, while anything is still
 * owed, leaves a successor cell under the same lock (same first 36 bytes of args) as its first
 * output. The step that leaves none is the last: nothing of the channel is left on chain (fiber-lib
 * v0.11.0-rc2 watchtower/actor.rs: `has_successor_commitment_output`, the 36-byte prefix search in
 * `try_settle_commitment_tx`). Every step for the pocket's own share, a hold that came back
 * included, needs the recovering device's signature, so the device must keep answering until that
 * last step. Neither the free balance arriving nor a time after a hold's expiry says that: the
 * channel's reserve and a returning hold can still be on chain then.
 */

/** A CKB JSON-RPC call: the server's gateway, or the browser's read-only passthrough. */
export type CkbRpc = (method: string, params: unknown[]) => Promise<unknown>;

export interface ChainScript { readonly code_hash: string; readonly hash_type: string; readonly args: string }

/** The commitment lock's args prefix that every successor cell of one channel keeps (pubkey hash, delay, commitment number). */
const COMMITMENT_PREFIX_BYTES = 36;
/** At most one step per payment in flight at the close, plus the last; Fiber caps a channel's TLCs well below this. */
const MAX_SETTLEMENT_STEPS = 512;
/** Pages of the commitment lock's history read (100 entries each); an attacker padding it can only delay, never fake, the end. */
const MAX_HISTORY_PAGES = 50;

export interface ChannelSettlement {
  /** The channel's settlement on chain is over: no cell descending from its commitment is still unspent. */
  readonly complete: boolean;
  /** What the settlement's own transactions paid to the destination, in the channel's units. */
  readonly arrived: bigint;
  /** Settlement transactions found so far, after the commitment. */
  readonly steps: number;
  /** The transactions that paid `destination` (the on-chain proof of what arrived), oldest first. */
  readonly paidBy: readonly string[];
}

type Tx = { inputs: Array<{ previous_output: { tx_hash: string; index: string } }>; outputs: Array<{ capacity: string; lock: ChainScript; type: ChainScript | null }>; outputs_data: string[] };
type TxWithStatus = { transaction: Tx | null; tx_status: { status: string } } | null;

const sameScript = (a: ChainScript, b: ChainScript) => a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();

/** The first 16 data bytes of an xUDT cell, little-endian. */
export function udtAmount(data: string): bigint {
  const hex = data.slice(2, 34);
  if (hex.length < 32) return 0n;
  let v = 0n;
  for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16));
  return v;
}

/** Plain CKB (cells without a type script) or `udt`'s amount that `tx` pays to `destination`. */
function paidTo(tx: Tx, destination: ChainScript, udt: ChainScript | null): bigint {
  let total = 0n;
  tx.outputs.forEach((o, i) => {
    if (!sameScript(o.lock, destination)) return;
    if (udt) {
      if (o.type && sameScript(o.type, udt)) total += udtAmount(tx.outputs_data[i] ?? "0x");
    } else if (!o.type) {
      total += BigInt(o.capacity);
    }
  });
  return total;
}

/**
 * Follow a force-closed channel's settlement forward from its commitment transaction (the hub's
 * `shutdown_transaction_hash`): each step is the transaction that spent the previous commitment
 * cell, found through the indexer's history of the commitment lock's prefix and checked input by
 * input. Only those transactions count towards `arrived`, so a deposit from anywhere else never
 * does. A shutdown transaction with more than one output is a mutual close, which settles at once.
 */
export async function settlementOf(rpc: CkbRpc, commitmentTxHash: string, destination: ChainScript, udt: ChainScript | null): Promise<ChannelSettlement> {
  const cache = new Map<string, Tx | null>();
  const getTx = async (hash: string): Promise<Tx | null> => {
    const key = hash.toLowerCase();
    if (!cache.has(key)) {
      const r = (await rpc("get_transaction", [hash])) as TxWithStatus;
      cache.set(key, r?.transaction && r.tx_status.status === "committed" ? r.transaction : null);
    }
    return cache.get(key) ?? null;
  };
  const commitment = await getTx(commitmentTxHash);
  if (!commitment) return { complete: false, arrived: 0n, steps: 0, paidBy: [] };
  const first = commitment.outputs[0];
  if (commitment.outputs.length !== 1 || !first || (first.lock.args.length - 2) / 2 < COMMITMENT_PREFIX_BYTES) {
    const paid = paidTo(commitment, destination, udt);
    return { complete: true, arrived: paid, steps: 0, paidBy: paid > 0n ? [commitmentTxHash.toLowerCase()] : [] };
  }
  const prefix: ChainScript = { ...first.lock, args: first.lock.args.slice(0, 2 + COMMITMENT_PREFIX_BYTES * 2).toLowerCase() };
  const carriesOn = (tx: Tx) => {
    const o = tx.outputs[0];
    return !!o && o.lock.code_hash === prefix.code_hash && o.lock.hash_type === prefix.hash_type && o.lock.args.toLowerCase().startsWith(prefix.args);
  };

  // Every transaction that spent a cell under this channel's commitment lock.
  const spenders: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    const res = (await rpc("get_transactions", [{ script: prefix, script_type: "lock", script_search_mode: "prefix" }, "asc", "0x64", ...(cursor ? [cursor] : [])])) as
      { objects: Array<{ tx_hash: string; io_type: string }>; last_cursor: string } | null;
    for (const o of res?.objects ?? []) if (o.io_type === "input" && !spenders.includes(o.tx_hash)) spenders.push(o.tx_hash);
    if (!res || res.objects.length < 100) break;
    cursor = res.last_cursor;
  }

  let current = { tx_hash: commitmentTxHash.toLowerCase(), index: 0 };
  let arrived = 0n;
  const paidBy: string[] = [];
  for (let steps = 0; steps < MAX_SETTLEMENT_STEPS; steps++) {
    let next: { hash: string; tx: Tx } | null = null;
    for (const hash of spenders) {
      const tx = await getTx(hash);
      if (tx?.inputs.some((i) => i.previous_output.tx_hash.toLowerCase() === current.tx_hash && Number(i.previous_output.index) === current.index)) { next = { hash, tx }; break; }
    }
    // Nothing has spent the current cell yet: it is still live, waiting for its next step.
    if (!next) return { complete: false, arrived, steps, paidBy };
    const paid = paidTo(next.tx, destination, udt);
    arrived += paid;
    if (paid > 0n) paidBy.push(next.hash.toLowerCase());
    if (!carriesOn(next.tx)) return { complete: true, arrived, steps: steps + 1, paidBy };
    current = { tx_hash: next.hash.toLowerCase(), index: 0 };
  }
  return { complete: false, arrived, steps: MAX_SETTLEMENT_STEPS, paidBy };
}

/**
 * The committed transaction that spent a channel's funding cell: its commitment transaction after
 * a force close, or the closing transaction of a mutual close. Null while the funding cell is
 * unspent (or the spender isn't indexed yet). `channelOutpoint` is Fiber's packed out point (the
 * funding transaction's hash, then its output index as 4 bytes little-endian), as `list_channels`
 * gives it. Read from the chain, so it holds even when a pocket's own view of the channel is stale.
 */
export async function closingTransaction(rpc: CkbRpc, channelOutpoint: string): Promise<string | null> {
  const hex = channelOutpoint.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{72}$/.test(hex)) return null;
  const fundingHash = `0x${hex.slice(0, 64)}`;
  const index = Number.parseInt(hex.slice(70, 72) + hex.slice(68, 70) + hex.slice(66, 68) + hex.slice(64, 66), 16);
  const funding = (await rpc("get_transaction", [fundingHash])) as TxWithStatus;
  const lock = funding?.transaction?.outputs[index]?.lock;
  if (!lock || funding?.tx_status.status !== "committed") return null;
  const res = (await rpc("get_transactions", [{ script: lock, script_type: "lock" }, "asc", "0x64"])) as { objects: Array<{ tx_hash: string; io_type: string }> } | null;
  for (const o of res?.objects ?? []) {
    if (o.io_type !== "input") continue;
    const spender = (await rpc("get_transaction", [o.tx_hash])) as TxWithStatus;
    if (spender?.tx_status.status !== "committed") continue;
    if (spender.transaction?.inputs.some((i) => i.previous_output.tx_hash.toLowerCase() === fundingHash && Number(i.previous_output.index) === index)) return o.tx_hash;
  }
  return null;
}

export interface RecoveryOutcome {
  /** Nothing more can come from this channel: its settlement on chain is over. */
  readonly finished: boolean;
  /** Finished with less than the pocket's free balance at the destination (paid elsewhere). */
  readonly short: boolean;
}

/**
 * A recovered channel is finished exactly when its settlement is complete on chain: until then a
 * step may still need the recovering device's signature (the pocket's reserve, a hold that came
 * back). What arrived is reported, never assumed: `short` marks a channel that finished paying the
 * destination less than the free balance it held (less the settlement fee, `feeAllowance`).
 */
export function recoveryOutcome(settlement: ChannelSettlement, balance: bigint, feeAllowance: bigint): RecoveryOutcome {
  if (!settlement.complete) return { finished: false, short: false };
  return { finished: true, short: settlement.arrived + feeAllowance < balance };
}

/** What a recovery asks the person to put in the old pocket's fee reserve when a step can't pay its own fee. */
export const RESERVE_TOP_UP = 100n * 100_000_000n;

/**
 * How much plain CKB to send to the fee reserve for the step the pocket reported it could not fund
 * (its reason, from the pocket's settlement funding). At least RESERVE_TOP_UP, which also clears the
 * 61 CKB a reserve cell needs; more when the reserve is known to be further short. What isn't used
 * goes back to the person's wallet when the recovery finishes.
 */
export function reserveTopUp(reason: string): bigint {
  const m = /(\d+) shannons short/.exec(reason);
  const missing = m ? BigInt(m[1] as string) : 0n;
  const wholeCkb = ((missing + 99_999_999n) / 100_000_000n) * 100_000_000n;
  return wholeCkb > RESERVE_TOP_UP ? wholeCkb : RESERVE_TOP_UP;
}

/**
 * How far one recovery-kit save may move the version ahead of the saved one. The pocket counts a save
 * before it is acknowledged, so a few failed saves leave gaps; a version far ahead would refuse every
 * later honest save, which is how a stolen session could destroy the backup (audit 06, M2).
 */
export const MAX_KIT_VERSION_STEP = 64;

/** Why a kit version is refused against the stored one (null: no kit yet), or null when it is accepted. */
export function kitVersionRefusal(stored: number | null, next: number): string | null {
  if (!Number.isSafeInteger(next) || next < 0) return "Malformed backup";
  const floor = stored ?? 0;
  if (stored !== null && next <= stored) return "A newer backup is already saved";
  if (next > floor + MAX_KIT_VERSION_STEP) return "This backup's version is too far ahead of the saved one";
  return null;
}
