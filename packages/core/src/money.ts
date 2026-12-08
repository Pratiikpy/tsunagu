/**
 * Money is always an integer in the asset's smallest unit. CKB is counted in shannons
 * (1 CKB = 10^8 shannons). Floating point never touches an amount.
 */

export const SHANNONS_PER_CKB = 100_000_000n;

/**
 * The smallest CKB pocket the hub opens. Fiber sets aside the closing cell for every channel: its
 * occupied capacity with the 58-byte commitment-lock args (8 + 32 + 1 + 58 = 99 CKB) plus 1 CKB
 * shutdown fee, so 100 CKB for any wallet lock with args up to 58 bytes (fiber-lib channel.rs
 * `reserved_capacity`, v0.11.0-rc2). The hub then auto-accepts only openings that bring at least
 * its `open_channel_auto_accept_min_ckb_funding_amount` after that: 100 CKB (Fiber's default, read
 * from the dev hub's node_info on 8 Dec). Below 200 CKB the opening waits at the hub forever.
 */
export const MIN_POCKET_FUNDING_SHANNONS = 200n * SHANNONS_PER_CKB;

/** Why an opening of this many shannons is refused, or null when it may go ahead. */
export function pocketFundingRefusal(fundingShannons: bigint): string | null {
  return fundingShannons < MIN_POCKET_FUNDING_SHANNONS
    ? `A pocket needs at least ${MIN_POCKET_FUNDING_SHANNONS / SHANNONS_PER_CKB} CKB to open. Nothing was taken.`
    : null;
}
const CKB_DECIMALS = 8;
const DECIMAL = /^(\d*)(?:\.(\d*))?$/;

/** Parse a user-typed CKB amount ("12", "0.5", ".5") into shannons. Throws on anything else. */
export function parseCkb(input: string): bigint {
  const text = input.trim();
  const match = DECIMAL.exec(text);
  const whole = match?.[1] ?? "";
  const fraction = match?.[2] ?? "";
  if (!match || (whole === "" && fraction === "")) {
    throw new RangeError(`Not a CKB amount: "${input}"`);
  }
  if (fraction.length > CKB_DECIMALS) {
    throw new RangeError(`CKB has at most ${CKB_DECIMALS} decimal places: "${input}"`);
  }
  const wholeShannons = BigInt(whole === "" ? "0" : whole) * SHANNONS_PER_CKB;
  const fractionShannons = BigInt(fraction.padEnd(CKB_DECIMALS, "0") || "0");
  return wholeShannons + fractionShannons;
}

/**
 * Why a typed amount can't be read, in words for the person, or null when it reads (or is still
 * empty, which the form's own limits answer). A refusal names what is wrong with what was typed,
 * not a limit it may already meet ("abc" used to read "Each person pays at least 1 CKB").
 */
export function amountInputProblem(input: string): string | null {
  const text = input.trim();
  if (text === "") return null;
  const match = DECIMAL.exec(text);
  if (!match || (match[1] === "" && (match[2] ?? "") === "")) return "Write the amount as a number, like 35 or 2.5";
  if ((match[2] ?? "").length > CKB_DECIMALS) return `Use at most ${CKB_DECIMALS} digits after the point`;
  return null;
}

/**
 * Why a typed number of people can't be read, or null when it is a whole number (or still empty).
 * Anything else is refused rather than read differently: "3.5" used to become 35.
 */
export function wholeNumberProblem(input: string): string | null {
  const text = input.trim();
  if (text === "" || /^\d+$/.test(text)) return null;
  return "Write a whole number of people, like 10";
}

/** Format shannons as the shortest exact CKB decimal, with thousands grouping. */
export function formatCkb(shannons: bigint): string {
  if (shannons < 0n) {
    throw new RangeError("Amounts are never negative");
  }
  const whole = (shannons / SHANNONS_PER_CKB).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (shannons % SHANNONS_PER_CKB).toString().padStart(CKB_DECIMALS, "0").replace(/0+$/, "");
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

export interface PlatformFee {
  /** What the hub keeps as its forwarding fee: floor(price × rate). */
  readonly fee: bigint;
  /** What the payment request is issued for; the payee receives exactly this. */
  readonly payeeAmount: bigint;
  /**
   * `max_fee_rate` for `send_payment`, per thousand of the payee amount. Fiber defaults it to
   * 5 (0.5%), which would cap the fee below a higher platform rate (observed in T-15).
   */
  readonly maxFeeRatePerThousand: bigint;
}

const BASIS_POINTS = 10_000n;

/**
 * Split a listed price into the platform fee and the payee's amount (LLD §6.8).
 * The fan pays `price` in total; the fee rounds down and the payee gets the remainder.
 */
export function platformFee(price: bigint, rateBasisPoints: number): PlatformFee {
  if (price <= 0n) {
    throw new RangeError("Price must be positive");
  }
  if (!Number.isInteger(rateBasisPoints) || rateBasisPoints < 0 || rateBasisPoints >= 10_000) {
    throw new RangeError("Fee rate must be a whole number of basis points in [0, 10000)");
  }
  const fee = (price * BigInt(rateBasisPoints)) / BASIS_POINTS;
  const payeeAmount = price - fee;
  const maxFeeRatePerThousand = fee === 0n ? 0n : (fee * 1000n + payeeAmount - 1n) / payeeAmount;
  return { fee, payeeAmount, maxFeeRatePerThousand };
}

/**
 * The smallest listed price whose payee amount is at least `net`, so a payer can cover the network
 * fee and the receiver gets the full amount (settle-up). The payee amount may exceed `net` by at
 * most a shannon or two from rounding; callers record the payee amount actually sent.
 */
export function grossForNet(net: bigint, rateBasisPoints: number): bigint {
  if (net <= 0n) throw new RangeError("Amount must be positive");
  let gross = (net * BASIS_POINTS + (BASIS_POINTS - BigInt(rateBasisPoints)) - 1n) / (BASIS_POINTS - BigInt(rateBasisPoints));
  while (platformFee(gross, rateBasisPoints).payeeAmount < net) gross++;
  while (gross > 1n && platformFee(gross - 1n, rateBasisPoints).payeeAmount >= net) gross--;
  return gross;
}
