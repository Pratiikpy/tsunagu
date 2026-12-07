import { loadWasm } from "./pocket-client";
import { PersonError } from "./person-error";

export interface FillProof {
  statement: { campaign_id: string; target: number; deadline_ms: number };
  kind: "group_order" | "goal";
  oraclePubkey: string;
  committedNonce: string;
  attestation: { nonce: string; s: string };
  holds: Array<{ paymentHash: string; status: string; gross: string }>;
}

export interface FillCheck {
  /** The oracle's signature uses the nonce it committed to when the order opened. */
  committed: boolean;
  /** The signature on "this order reached its target by its deadline" is valid for the oracle's key. */
  signed: boolean;
  /** The held payments meet the target (count for a group order, amount for a goal). */
  reached: boolean;
  /** Payments taken or held, and their total. */
  paid: number;
  total: bigint;
  proof: FillProof;
}

const strip = (h: string) => h.replace(/^0x/, "").toLowerCase();

/**
 * Check a confirmed order's fill proof in this browser, with the same Rust code the pockets use
 * (ADR-5): nobody has to take Tsunagu's word that an order filled. The held count comes from
 * Tsunagu's records of the hub; the signature and the commitment are checked here.
 */
export async function checkFillProof(campaignId: string): Promise<FillCheck> {
  const r = await fetch(`/api/campaigns/${campaignId}/proof`);
  if (!r.ok) throw new PersonError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The proof couldn't be fetched");
  const proof = (await r.json()) as FillProof;
  const wasm = await loadWasm();
  const signed = wasm.verifyAttestation(proof.oraclePubkey, JSON.stringify(proof.statement), JSON.stringify(proof.attestation));
  const committed = strip(proof.attestation.nonce) === strip(proof.committedNonce);
  const taken = proof.holds.filter((h) => h.status === "paid" || h.status === "held");
  const total = taken.reduce((s, h) => s + BigInt(h.gross), 0n);
  const reached = proof.kind === "goal" ? total >= BigInt(proof.statement.target) : taken.length >= proof.statement.target;
  return { committed, signed, reached, paid: taken.length, total, proof };
}

/** Whether one payment (by its hash) is among an order's paid payments in its proof. */
export function paidInProof(proof: FillProof, paymentHash: string): boolean {
  return proof.holds.some((h) => strip(h.paymentHash) === strip(paymentHash) && h.status === "paid");
}
