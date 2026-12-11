/**
 * Where a closed channel's money stands, for the pocket screen (audit 09 P1-1). Read from the
 * chain, never assumed: a closed channel is not "money back in your wallet" until the chain shows
 * the transactions that paid the pocket's exit address.
 */
import type { PocketAsset, Script } from "./assets.js";

/**
 * - `closing`: the hub reports the channel closed or closing, but no closing transaction is
 *   committed on chain yet.
 * - `waiting`: a force close is on chain; the network's safety wait (the commitment delay) runs
 *   before the pocket's share can be claimed.
 * - `returning`: this pocket signed its settlement; the hub's watchtower is sending it.
 * - `returned`: the chain shows the settlement complete; `proofTxs` paid the exit address.
 */
export type ClosureStage = "closing" | "waiting" | "returning" | "returned";

export interface ChannelClosure {
  readonly channelId: string;
  /** Null for the CKB channel. */
  readonly asset: PocketAsset | null;
  /** The exit script the money returns to (the address it came from). */
  readonly destination: Script;
  /** The transaction that spent the channel's funding cell: a commitment (force close) or a mutual close. */
  readonly closingTx: string | null;
  /** The person took the money out themselves (a cooperative close), rather than the hub closing it. */
  readonly byYou: boolean;
  readonly stage: ClosureStage;
  /** What the settlement has paid the exit address so far, in the channel's units. */
  readonly arrived: bigint;
  /** The transactions that paid the exit address, oldest first: the on-chain proof. */
  readonly proofTxs: readonly string[];
  /** When the safety wait ends (ms), estimated from the closing block's time; null when unknown or over. */
  readonly waitEndsAt: number | null;
  /** Why the settlement could not be signed yet (the fee reserve is short), or null. */
  readonly needsFeeReserve: string | null;
  /** The last error signing the settlement (retried every round), or null. */
  readonly problem: string | null;
}

export function closureStage(input: { closingTx: string | null; complete: boolean; signed: boolean }): ClosureStage {
  if (!input.closingTx) return "closing";
  if (input.complete) return "returned";
  return input.signed ? "returning" : "waiting";
}

/**
 * When a force close's safety wait ends: the closing transaction's block time plus the commitment
 * delay. An estimate (epochs vary in length), shown as "about"; null when the block is unknown.
 */
export async function safetyWaitEndsAt(ckb: (method: string, params: unknown[]) => Promise<unknown>, closingTx: string, delayMs: number): Promise<number | null> {
  const tx = (await ckb("get_transaction", [closingTx])) as { tx_status?: { status?: string; block_hash?: string | null } } | null;
  const blockHash = tx?.tx_status?.status === "committed" ? tx.tx_status.block_hash : null;
  if (!blockHash) return null;
  const header = (await ckb("get_header", [blockHash])) as { timestamp?: string } | null;
  return header?.timestamp ? Number(BigInt(header.timestamp)) + delayMs : null;
}
