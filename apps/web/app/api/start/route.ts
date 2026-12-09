import { askFaucet, exchangesLive, guideView, recordStep, saveWallet, type WalletKind } from "@/lib/onboarding";
import { jsonError, requireUser } from "@/lib/server";

/**
 * The guided start (PLAN 10.2). GET: where the person is, with their wallet's balance read live
 * from the chain (the screen polls it while waiting for money). POST: save the wallet that will
 * fill the pocket, ask the testnet faucet, or note that a step failed on the device.
 */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await guideView(user.id);
  const wantsExchanges = new URL(request.url).searchParams.get("exchanges") === "1";
  const exchanges = wantsExchanges && view.network === "mainnet" ? await exchangesLive() : null;
  return Response.json({ ...view, exchanges }, { headers: { "cache-control": "no-store" } });
}

const KINDS: readonly WalletKind[] = ["joyid", "test-key", "dev-funder"];
const DEVICE_FAILURES = ["wallet", "pocket"] as const;

export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { action?: unknown; kind?: unknown; address?: unknown; step?: unknown; reason?: unknown } | null;
  if (!body || typeof body.action !== "string") return jsonError(400, "Malformed request");

  if (body.action === "wallet") {
    if (typeof body.kind !== "string" || !(KINDS as readonly string[]).includes(body.kind)) return jsonError(400, "Unknown wallet");
    const problem = await saveWallet(user.id, body.kind as WalletKind, typeof body.address === "string" ? body.address.trim() : null);
    if (problem) return jsonError(400, problem);
    return Response.json(await guideView(user.id));
  }

  if (body.action === "faucet") {
    const result = await askFaucet(user.id);
    if (!result.ok) return Response.json({ error: result.message, reason: result.reason }, { status: result.reason === "wait" ? 429 : result.reason === "unreachable" ? 502 : 400 });
    return Response.json(await guideView(user.id));
  }

  // A step that failed in the browser (the wallet didn't connect, the pocket didn't open): kept
  // for the operator's drop-off. The reason is a short code from our own screen, never free text.
  if (body.action === "failed") {
    if (typeof body.step !== "string" || !(DEVICE_FAILURES as readonly string[]).includes(body.step)) return jsonError(400, "Unknown step");
    const reason = typeof body.reason === "string" && /^[a-z-]{1,40}$/.test(body.reason) ? body.reason : "unknown";
    await recordStep(user.id, body.step as (typeof DEVICE_FAILURES)[number], "failed", reason);
    return new Response(null, { status: 204 });
  }

  return jsonError(400, "Unknown action");
}
