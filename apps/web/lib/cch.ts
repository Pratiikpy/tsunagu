import "server-only";
import { DEFAULT_LIGHTNING_TTL_S, lightningInvoiceTerms, type CchOrderView, type LightningInvoiceTerms } from "@tsunagu/core";

/**
 * Fiber's Cross-Chain Hub (CCH) as Tsunagu's server uses it (PLAN 10.1). The operator runs a Fiber
 * node with the `cch` service next to an LND node, and names its RPC here. Only the server talks to
 * it: its token (a biscuit with `write` and `read("cch")`) never reaches a browser.
 *
 * Settings (all server-side):
 * - CCH_RPC_URL: the CCH node's RPC. Lightning is off without it.
 * - CCH_RPC_TOKEN: its bearer token, when the node requires one.
 * - CCH_MIN_INVOICE_EXPIRY_S: the node's `min_outgoing_invoice_expiry_delta_seconds` (Fiber's default is 6 h).
 * - LIGHTNING_TTL_S: how long a Lightning request stays payable (default one hour); it must exceed
 *   the minimum above by LIGHTNING_EXPIRY_MARGIN_S, and is how long a creator can be away.
 * - CCH_MAX_BASE_FEE_SATS / CCH_MAX_FEE_RATE_PPM: the most the CCH may charge; an order with a higher
 *   fee is refused before the fan sees it (Fiber's defaults are 100 sats and 3,000 per million).
 */

export class CchError extends Error {
  constructor(public readonly kind: "unreachable" | "refused" | "bad_response", message: string) {
    super(message);
    this.name = "CchError";
  }
  static override [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof Error && value.name === "CchError";
  }
}

const DEFAULT_MIN_EXPIRY_S = 6 * 3600;
const TIMEOUT_MS = 20_000;

function wholeSetting(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a whole number`);
  return Number(raw);
}

export interface CchSettings {
  url: string;
  terms: LightningInvoiceTerms;
  maxBaseFeeSats: bigint;
  maxFeeRatePerMillion: bigint;
}

/** The CCH settings, or null when Lightning is off here. Throws when they are set but can't work. */
export function cchSettings(): CchSettings | null {
  const url = process.env.CCH_RPC_URL?.trim();
  if (!url) return null;
  const terms = lightningInvoiceTerms(wholeSetting("LIGHTNING_TTL_S", DEFAULT_LIGHTNING_TTL_S), wholeSetting("CCH_MIN_INVOICE_EXPIRY_S", DEFAULT_MIN_EXPIRY_S));
  return {
    url,
    terms,
    maxBaseFeeSats: BigInt(wholeSetting("CCH_MAX_BASE_FEE_SATS", 100)),
    maxFeeRatePerMillion: BigInt(wholeSetting("CCH_MAX_FEE_RATE_PPM", 3000)),
  };
}

async function call(method: string, params: unknown[]): Promise<unknown> {
  const settings = cchSettings();
  if (!settings) throw new CchError("refused", "Lightning payments aren't set up here.");
  const token = process.env.CCH_RPC_TOKEN?.trim();
  let res: Response;
  try {
    res = await fetch(settings.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CchError("unreachable", `${method}: the Lightning bridge didn't answer`);
  }
  const body = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
  if (!body) throw new CchError("bad_response", `${method}: HTTP ${res.status}`);
  if (body.error) throw new CchError("refused", `${method}: ${body.error.message ?? "refused"}`);
  return body.result;
}

/**
 * Ask the CCH for a Lightning invoice that pays this Fiber invoice (the creator's pocket's sha256
 * invoice in wBTC). The same invoice twice returns the same order (spike, case E).
 */
export function receiveBtc(fiberInvoice: string): Promise<CchOrderView> {
  return call("receive_btc", [{ fiber_pay_req: fiberInvoice }]) as Promise<CchOrderView>;
}

/**
 * A take-out to Lightning: the CCH answers with a Fiber invoice in wBTC that the creator's pocket
 * pays, and pays her Lightning invoice once it is paid (spike, case J).
 */
export function sendBtc(lightningInvoice: string, currency: string): Promise<CchOrderView> {
  return call("send_btc", [{ btc_pay_req: lightningInvoice, currency }]) as Promise<CchOrderView>;
}

/** The CCH's order for a payment hash. */
export function getCchOrder(paymentHash: string): Promise<CchOrderView> {
  return call("get_cch_order", [{ payment_hash: paymentHash }]) as Promise<CchOrderView>;
}

/**
 * The secret of a Lightning payment that went through, read from the CCH node's own record of the
 * Fiber payment it made to the creator's pocket (the pocket revealed it to be paid). The fan's
 * Lightning wallet holds the same secret as proof of payment. Null until it has gone through.
 */
export async function swapPreimage(paymentHash: string): Promise<string | null> {
  const p = (await call("get_payment", [{ payment_hash: paymentHash }]).catch(() => null)) as { status?: string; payment_preimage?: string } | null;
  return p?.status === "Success" && typeof p.payment_preimage === "string" && /^0x[0-9a-f]{64}$/.test(p.payment_preimage) ? p.payment_preimage : null;
}
