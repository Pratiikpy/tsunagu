"use client";

import { formatAmount, formatBalance } from "@tsunagu/core";
import type { LastKnown } from "@/lib/pocket-snapshot";
import { LocalPrice } from "../_ui/LocalPrice";

/**
 * Before the pocket is opened on a pocket screen (add money, take money out): what it is for, and
 * the last balance the hub saw (visual audit P2 #28: these screens were blank until a button was
 * pressed, with no word on why).
 */
export function LastKnownCard({ lastKnown, line }: { lastKnown: LastKnown | null; line: string }) {
  const ckb = lastKnown?.ckb ? BigInt(lastKnown.ckb.spendable) : null;
  const tokens = [
    lastKnown?.rusd && BigInt(lastKnown.rusd.spendable) > 0n ? formatAmount(BigInt(lastKnown.rusd.spendable), "rusd") : null,
    lastKnown?.wbtc && BigInt(lastKnown.wbtc.spendable) > 0n ? formatAmount(BigInt(lastKnown.wbtc.spendable), "wbtc") : null,
  ].filter(Boolean);
  return (
    <div className="card last-known-card" data-testid="last-known">
      {ckb !== null && (
        <div className="kv"><span>Last known balance</span><span className="display" data-shannons={ckb.toString()}>{formatBalance(ckb, "ckb")}<LocalPrice shannons={ckb} /></span></div>
      )}
      {tokens.length > 0 && <p className="sub" style={{ margin: 0 }}>Also {tokens.join(" and ")}.</p>}
      <p className="lead" style={{ margin: 0 }}>{line}</p>
    </div>
  );
}
