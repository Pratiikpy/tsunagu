/**
 * Group orders from the browser (ADR-5). The fan's pocket makes the secret and seals it; the
 * creator's pocket holds payments on the fans' hashes, and can only take them after the oracle has
 * signed that the order filled. Every money state is still read from the hub by the server.
 */
import type { Pocket, SettleOutcome } from "@tsunagu/pocket";
import type { AssetId } from "@tsunagu/core";
import { loadWasm, payingChannel, requestStatus } from "./pocket-client";
import { PersonError } from "./person-error";

export { payingChannel };

const FOLLOW_MS = 3000;
/**
 * A hold only completes at settlement, so joining follows it until the server reads it as held.
 * If the creator is away, the money waits on the network for her device instead; that can take
 * hours, so after a minute the join returns "waiting" and the page says so.
 */
const JOIN_LIMIT_MS = 60_000;

async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "That didn't work. Try again.");
  return j;
}

export interface NewOrder { title: string; description: string; unitPrice: bigint; target: number; deadlineMs: number; asset?: AssetId; /** Her own-money price (ADR-223), or null in the asset. */ local?: { currency: string; fields: Record<string, string | string[]> } | null; /** What she asks each joiner (ADR-192). */ join?: { options: string[]; optionLabel: string; contactPrompt: string; maxPerJoiner: number } }
export interface NewGoal { title: string; description: string; targetAmount: bigint; minShare: bigint; deadlineMs: number; asset?: AssetId; local?: { currency: string; fields: Record<string, string | string[]> } | null }


/** Publish a funding goal: like a group order, but it fills on the amount held. */
export async function startGoal(pocket: Pocket, goal: NewGoal): Promise<{ id: string }> {
  const creatorPledgeKey = await pocket.pledgePublicKey();
  return post("/api/campaigns", { ...goal, kind: "goal", targetAmount: goal.targetAmount.toString(), minShare: goal.minShare.toString(), creatorPledgeKey });
}

/** Publish a group order. The pocket sends its pledge public key; the server has the oracle commit. */
export async function startGroupOrder(pocket: Pocket, order: NewOrder): Promise<{ id: string }> {
  const creatorPledgeKey = await pocket.pledgePublicKey();
  return post("/api/campaigns", { ...order, unitPrice: order.unitPrice.toString(), creatorPledgeKey });
}

/**
 * Join: make a secret on this device, seal it into a pledge bound to this order, send the hash and
 * pledge (never the secret), then pay the creator's hold invoice as a hold until the deadline.
 */
export async function joinGroupOrder(pocket: Pocket, campaignId: string, honest = true, amount?: bigint, details?: { quantity: number; option?: string | null; contact?: string | null }): Promise<{ id: string; status: string }> {
  const view = (await (await fetch(`/api/campaigns/${campaignId}`)).json()) as { terms?: unknown; error?: string };
  if (!view.terms) throw new PersonError(view.error ?? "This order can't be joined right now");
  const wasm = await loadWasm();
  // `honest = false` exists only for the dev-chain test of the blame path: it seals a decoy, so the
  // creator's pocket cannot open it and must refund it with a proof (the adversary simulation).
  const make = honest ? wasm.fanCreatePledge : (wasm as unknown as { fanCreateBadPledge: (t: string) => string }).fanCreateBadPledge;
  const made = JSON.parse(make(JSON.stringify(view.terms))) as { payment_hash: string; pledge: unknown };
  const join = await post<{ id: string; invoice: string; paymentHash: string; price: string; deadlineMs: number; finalExpiryDeltaMs: number; assetId?: AssetId }>(
    `/api/campaigns/${campaignId}/join`, { pledge: made.pledge, paymentHash: `0x${made.payment_hash}`, ...(amount ? { amount: amount.toString() } : {}), ...(details ?? {}) }, { "idempotency-key": crypto.randomUUID() });
  try {
    const sent = await pocket.pay(join.invoice, join.paymentHash, BigInt(join.price), { deadlineMs: join.deadlineMs, hashAlgorithm: "sha256", finalExpiryDeltaMs: join.finalExpiryDeltaMs }, FOLLOW_MS,
      payingChannel(pocket, join.assetId ?? "ckb"));
    if (sent === "Failed") throw new Error("Your pocket couldn't hold the money for this order. Nothing was taken; try again.");
  } catch (e) {
    // Nothing left the pocket: give the place up, so the order counts true and joining again works.
    await fetch(`/api/campaigns/${campaignId}/join/abandon`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId: join.id }) }).catch(() => undefined);
    throw e;
  }
  // Keep signing until the hub holds the money for the creator (or gives it back).
  const until = Date.now() + JOIN_LIMIT_MS;
  while (Date.now() < until) {
    const s = await requestStatus(join.id).catch(() => null);
    if (s && ["held", "paid", "refunded", "failed", "expired"].includes(s.status)) return { id: join.id, status: s.status };
    await pocket.follow(join.paymentHash, FOLLOW_MS).catch(() => undefined);
  }
  return { id: join.id, status: "waiting" };
}

/** Confirm a filled order: the oracle signs, this pocket opens each pledge and settles. */
export async function confirmGroupOrder(pocket: Pocket, campaignId: string, beforeCollect?: (paymentHash: string, preimage: string) => Promise<void>): Promise<SettleOutcome[]> {
  const { attestation, holds } = await post<{ attestation: unknown; holds: Array<{ paymentHash: string; pledge: unknown }> }>(`/api/campaigns/${campaignId}/confirm`, {});
  const outcomes = await pocket.settleHolds(holds, attestation, beforeCollect);
  await post(`/api/campaigns/${campaignId}/settled`, { outcomes });
  return outcomes;
}

/** Close an order (early, or after its deadline) and give every held payment back. */
export async function closeGroupOrder(pocket: Pocket, campaignId: string): Promise<number> {
  const { cancel } = await post<{ cancel: string[] }>(`/api/campaigns/${campaignId}/close`, {});
  for (const hash of cancel) await pocket.cancelHold(hash);
  await fetch(`/api/campaigns/${campaignId}`);
  return cancel.length;
}
