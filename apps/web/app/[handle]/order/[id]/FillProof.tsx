"use client";

import { formatAmount, type AssetId } from "@tsunagu/core";
import { useState } from "react";
import { checkFillProof, type FillCheck } from "@/lib/fill-proof-client";
import { friendlyError } from "@/lib/person-error";

/**
 * "Check it yourself": the order's fill proof, verified in the reader's own browser with the same
 * Rust code the pocket uses. Nobody has to take Tsunagu's word that an order filled.
 */
export function FillProof({ campaignId, asset = "ckb" }: { campaignId: string; asset?: AssetId }) {
  const [result, setResult] = useState<FillCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCheck() {
    setBusy(true); setError(null);
    try {
      setResult(await checkFillProof(campaignId));
    } catch (e) {
      setError(friendlyError(e, "The proof couldn't be checked"));
    } finally {
      setBusy(false);
    }
  }

  const mark = (ok: boolean) => <span className={`pill ${ok ? "ok" : ""}`} style={{ fontSize: 11 }}>{ok ? "Checked" : "Failed"}</span>;
  return (
    // A collapsed extra for the curious (fan audit F-33): the order's own screen stays plain.
    <details className="card proof-details" style={{ gap: 8 }} data-testid="fill-proof">
      <summary id="proof-title"><strong>Check it filled, yourself</strong></summary>
      <span className="sub">An independent signer at Tsunagu (the oracle) signs only when an order fills. Your browser can check that signature with the same code the pockets use.</span>
      {!result && <button type="button" className="btn second plain small" disabled={busy} onClick={handleCheck}>{busy ? "Checking…" : "Check the proof"}</button>}
      {error && <div className="alert" role="alert">{error}</div>}
      {result && (
        <ul className="proof-list" data-testid="proof-result" data-ok={result.committed && result.signed && result.reached}>
          <li>{mark(result.committed)}<span>The oracle committed to this order when it opened (its nonce {result.proof.committedNonce.slice(0, 14)}…).</span></li>
          <li>{mark(result.signed)}<span>Its signature on &ldquo;this order reached its target by its deadline&rdquo; is valid for key {result.proof.oraclePubkey.slice(0, 14)}….</span></li>
          <li>{mark(result.reached)}<span>{result.proof.kind === "goal"
            ? `${formatAmount(result.total, asset)} held of ${formatAmount(BigInt(result.proof.statement.target), asset)}.`
            : `${result.heldAtSigning} payments held of ${result.proof.statement.target} needed when it was confirmed.`}{result.returned ? ` ${result.returned} of them couldn't be taken and went back to the person who joined.` : ""} The payments, by hash: {result.proof.holds.map((h) => h.paymentHash.slice(0, 10)).join(", ")}.</span></li>
          <li className="sub">The held count comes from Tsunagu&apos;s records of the hub; the signature and commitment you checked here yourself.</li>
        </ul>
      )}
    </details>
  );
}
