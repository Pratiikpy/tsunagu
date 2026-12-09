import { clientAddressFrom } from "@tsunagu/core";
import { HubError } from "@tsunagu/gateway";
import { CchError } from "@/lib/cch";
import { PayeeBusyError, ReceiveLimitError } from "@/lib/charge";
import { CheckoutRefused, startLightningCheckout } from "@/lib/lightning-checkout";
import { jsonError, log } from "@/lib/server";

/**
 * Start paying with Bitcoin Lightning (PLAN 10.1). No account: anyone with a Lightning wallet can
 * pay a treat, a shop item, an unlock or a bill. The answer is the checkout's id and an access key
 * that only this caller holds; the Lightning invoice is read with both (GET /api/lightning/[id]).
 * Nothing is created when it is refused, and nothing is ever taken before the fan pays.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return jsonError(400, "Send what you are paying for");
  const address = clientAddressFrom(request.headers.get("x-forwarded-for"), request.headers.get("x-real-ip"), process.env.TRUST_PROXY_HEADERS);
  try {
    const created = await startLightningCheckout(body, address);
    return Response.json(created, { status: 201 });
  } catch (e) {
    if (e instanceof CheckoutRefused) return jsonError(e.status, e.message);
    if (e instanceof ReceiveLimitError) return jsonError(409, e.message);
    if (e instanceof PayeeBusyError) return jsonError(503, e.message);
    if (e instanceof CchError) {
      log.error("lightning_cch_error", { kind: e.kind, error: e.message });
      // The CCH checks it can reach the creator before it makes a Lightning invoice ("preflight").
      return jsonError(502, /preflight|route|no path|capacity|insufficient/i.test(e.message)
        ? "The Lightning bridge can't reach this creator's pocket right now. Nothing was created or taken; please try again later."
        : "The Lightning bridge didn't answer. Nothing was created or taken; please try again in a minute.");
    }
    if (e instanceof HubError) {
      log.error("lightning_hub_error", { error: e.message });
      return jsonError(502, "The network couldn't create this payment. Nothing was created or taken; please try again.");
    }
    throw e;
  }
}

export const dynamic = "force-dynamic";
