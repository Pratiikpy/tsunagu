"use client";

import type { AssetId } from "@tsunagu/core";

/**
 * CKB or RUSD for a block's price, as a two-way segmented control. Shown only where RUSD is
 * available on this network; the wording names who pays, which differs per block. A block that has
 * taken money keeps its asset: `lockedReason` turns the switch off and says why, before anyone tries.
 */
export function AssetChoice({ asset, onChange, legend = "Fans pay in", disabled = false, lockedReason = null }: {
  asset: AssetId; onChange: (a: AssetId) => void; legend?: string; disabled?: boolean; lockedReason?: string | null;
}) {
  const locked = Boolean(lockedReason);
  return (
    <fieldset className={`form-field asset-choice${locked ? " locked" : ""}`} data-testid="asset-choice" disabled={disabled || locked} aria-describedby={locked ? "asset-locked" : undefined}>
      <legend>{legend}</legend>
      <div className="segmented">
        {(["ckb", "rusd"] as const).map((a) => (
          <label key={a} className={asset === a ? "on" : ""}>
            <input type="radio" name="asset" value={a} checked={asset === a} onChange={() => onChange(a)} />
            {a === "ckb" ? "CKB" : "RUSD"}
          </label>
        ))}
      </div>
      {locked
        ? <span className="sub" id="asset-locked" data-testid="asset-locked">{lockedReason}</span>
        : <span className="sub">{asset === "rusd" ? "RUSD is a digital dollar: 1 RUSD is always 1 US dollar, so your prices hold their value." : "CKB is the money Tsunagu runs on. Its value moves from day to day; you'll see each price in your own money as you type it."}</span>}
    </fieldset>
  );
}
