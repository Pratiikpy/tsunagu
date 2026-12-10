import { formatPrice, type AssetId } from "@tsunagu/core";

/** The floor rounded up to a price a person would say: whole CKB, cents of RUSD, sats. */
function roundUp(units: bigint, asset: AssetId): bigint {
  const step = asset === "ckb" ? 100_000_000n : asset === "rusd" ? 1_000_000n : 1n;
  return ((units + step - 1n) / step) * step;
}

/**
 * Why Lightning isn't offered for a price below the floor (ADR-112), in one plain line, e.g.
 * "Lightning isn't offered under about 101 CKB here: the Bitcoin bridge's fee would be most of the
 * payment." Pages read the floor's figure from this line; tests read it from the page.
 */
export function lightningFloorLine(min: bigint, asset: AssetId): string {
  return `Lightning isn't offered under about ${formatPrice(roundUp(min, asset), asset)} here: the Bitcoin bridge's fee would be most of the payment.`;
}

/** Whether a price is below the Lightning floor; a floor that couldn't be priced (null) is left to the server. */
export function belowLightningFloor(price: bigint, min: string | null | undefined): boolean {
  return min !== null && min !== undefined && price < BigInt(min);
}
