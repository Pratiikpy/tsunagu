"use client";

import { formatAmount, formatCkb, type AssetId } from "@tsunagu/core";
import { useState } from "react";
import { loadWasm } from "@/lib/pocket-client";

type Proof = {
  statement: { campaign_id: string; target: number; deadline_ms: number }; kind: "group_order" | "goal";
  oraclePubkey: string; committedNonce: string; attestation: { nonce: string; s: string };
  holds: Array<{ paymentHash: string; status: string; gross: string }>;
};
type Result = { committed: boolean; signed: boolean; reached: boolean; paid: number; total: bigint; proof: Proof };

const strip = (h: string) => h.replace(/^0x/, "").toLowerCase();

/**
 * "Check it yourself": the order's fill proof, verified in the reader's own browser with the same
 * Rust code the pocket uses. Nobody has to take Tsunagu's word that an order filled.
 */
export function FillProof({ campaignId, asset = "ckb" }: { campaignId: string; asset?: AssetId }) {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCheck() {
    setBusy(true); setError(null);
    try {
      const r = await fetch(`/api/campaigns/${campaignId}/proof`);
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The proof couldn't be fetched");
      const proof = (await r.json()) as Proof;
      const wasm = await loadWasm();
      const signed = wasm.verifyAttestation(proof.oraclePubkey, JSON.stringify(proof.statement), JSON.stringify(proof.attestation));
      const committed = strip(proof.attestation.nonce) === strip(proof.committedNonce);
      const taken = proof.holds.filter((h) => h.status === "paid" || h.status === "held");
      const total = taken.reduce((s, h) => s + BigInt(h.gross), 0n);
      const reached = proof.kind === "goal" ? total >= BigInt(proof.statement.target) : taken.length >= proof.statement.target;
      setResult({ committed, signed, reached, paid: taken.length, total, proof });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The proof couldn't be checked");
    } finally {
      setBusy(false);
    }
  }

  const mark = (ok: boolean) => <span className={`pill ${ok ? "ok" : ""}`} style={{ fontSize: 11 }}>{ok ? "Checked" : "Failed"}</span>;
  return (
    <section className="card" style={{ gap: 8 }} aria-labelledby="proof-title" data-testid="fill-proof">
      <strong id="proof-title">Check it yourself</strong>
      <span className="sub">Tsunagu&apos;s oracle signs only when an order fills. Your browser can check that signature with the same code the pockets use.</span>
      {!result && <button type="button" className="btn second plain small" disabled={busy} onClick={handleCheck}>{busy ? "Checking…" : "Check the proof"}</button>}
      {error && <div className="alert" role="alert">{error}</div>}
      {result && (
        <ul className="proof-list" data-testid="proof-result" data-ok={result.committed && result.signed && result.reached}>
          <li>{mark(result.committed)}<span>The oracle committed to this order when it opened (its nonce {result.proof.committedNonce.slice(0, 14)}…).</span></li>
          <li>{mark(result.signed)}<span>Its signature on &ldquo;this order reached its target by its deadline&rdquo; is valid for key {result.proof.oraclePubkey.slice(0, 14)}….</span></li>
          <li>{mark(result.reached)}<span>{result.proof.kind === "goal"
            ? `${formatCkb(result.total)} held of ${formatAmount(BigInt(result.proof.statement.target), asset)}.`
            : `${result.paid} payments held of ${result.proof.statement.target} needed.`} The payments, by hash: {result.proof.holds.map((h) => h.paymentHash.slice(0, 10)).join(", ")}.</span></li>
          <li className="sub">The held count comes from Tsunagu&apos;s records of the hub; the signature and commitment you checked here yourself.</li>
        </ul>
      )}
    </section>
  );
}
