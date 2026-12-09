import { FAUCET_CLAIM_CKB } from "./onboarding.js";

/**
 * The CKB testnet faucet (Nervos Pudge Faucet, faucet.nervos.org). Its page posts to an open JSON
 * API with no captcha, read from its own bundle on 9 Dec 2026 and tried the same day:
 *   POST https://faucet-api.nervos.org/claim_events {"claim_event":{"address_hash","amount"}}
 * answers 200 with {"data":{"id","attributes":{"status":"pending",...}}}, or 422 with
 * {"errors":[{"detail":"Address is invalid."}]}. Amounts are 10000 or 100000; an address may receive
 * 300,000 CKB a month. The claim to a JoyID-lock testnet address was sent and committed on chain
 * within two minutes (tx 0x80d14261…bda8dd).
 */

export const FAUCET_API = "https://faucet-api.nervos.org";
export const FAUCET_PAGE = "https://faucet.nervos.org";

export type FaucetResult =
  | { readonly ok: true; readonly claimId: string }
  | { readonly ok: false; readonly reason: "invalid-address" | "monthly-limit" | "refused" | "unreachable"; readonly message: string };

const SENTENCES: Record<Exclude<FaucetResult, { ok: true }>["reason"], string> = {
  "invalid-address": "The free test money service didn't accept your wallet's address. Make sure your wallet is on the CKB testnet.",
  "monthly-limit": "Your wallet has already had this month's free test money (300,000 CKB). Use the money already in it, or try again next month.",
  refused: "The free test money service said no this time. Try again in a few minutes, or get it on its own page.",
  unreachable: "The free test money service isn't answering right now. Try again in a few minutes, or get it on its own page.",
};

/** Ask the faucet to send FAUCET_CLAIM_CKB to `address`. Never throws: every failure is a result with our own sentence. */
export async function claimFaucet(address: string, fetchFn: typeof fetch = fetch, timeoutMs = 15_000): Promise<FaucetResult> {
  let response: Response;
  try {
    response = await fetchFn(`${FAUCET_API}/claim_events`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ claim_event: { address_hash: address, amount: String(FAUCET_CLAIM_CKB) } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail("unreachable");
  }
  const body = (await response.json().catch(() => null)) as { data?: { id?: unknown }; errors?: Array<{ detail?: unknown }> } | null;
  if (response.ok && body?.data && (typeof body.data.id === "string" || typeof body.data.id === "number")) return { ok: true, claimId: String(body.data.id) };
  if (response.status >= 500 || response.status === 429) return fail(response.status === 429 ? "refused" : "unreachable");
  const detail = String(body?.errors?.[0]?.detail ?? "");
  if (/address/i.test(detail) && /invalid/i.test(detail)) return fail("invalid-address");
  if (/300,?000|this month|next month/i.test(detail)) return fail("monthly-limit");
  return fail(response.ok ? "unreachable" : "refused");
}

function fail(reason: Exclude<FaucetResult, { ok: true }>["reason"]): FaucetResult {
  return { ok: false, reason, message: SENTENCES[reason] };
}
