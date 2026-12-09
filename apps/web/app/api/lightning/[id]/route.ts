import { lightningView } from "@/lib/lightning";
import { jsonError } from "@/lib/server";

/**
 * A Lightning checkout as its fan sees it: the invoice to pay, the sats and the bridge's fee, the
 * expiry, and where the payment is now (read fresh from the Cross-Chain Hub). Only the caller that
 * started it can read it: the access key travels in a header, never in a URL a log might keep.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = request.headers.get("x-lightning-key") ?? "";
  const view = await lightningView(id, key);
  if (!view) return jsonError(404, "No such Lightning payment");
  return Response.json(view, { headers: { "cache-control": "no-store" } });
}

export const dynamic = "force-dynamic";
