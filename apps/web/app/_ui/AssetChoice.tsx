"use client";

import type { AssetId } from "@tsunagu/core";

/**
 * CKB or RUSD for a block's price, as a two-way segmented control. Shown only where RUSD is
 * available on this network; the wording names who pays, which differs per block.
 */
export function AssetChoice({ asset, onChange, legend = "Fans pay in", disabled = false }: { asset: AssetId; onChange: (a: AssetId) => void; legend?: string; disabled?: boolean }) {
  return (
    <fieldset className="form-field asset-choice" data-testid="asset-choice" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="segmented">
        {(["ckb", "rusd"] as const).map((a) => (
          <label key={a} className={asset === a ? "on" : ""}>
            <input type="radio" name="asset" value={a} checked={asset === a} onChange={() => onChange(a)} />
            {a === "ckb" ? "CKB" : "RUSD"}
          </label>
        ))}
      </div>
      <span className="sub">{asset === "rusd" ? "RUSD is a stablecoin worth one US dollar, so your prices hold their value." : "CKB is the network's own coin; its price moves."}</span>
    </fieldset>
  );
}
