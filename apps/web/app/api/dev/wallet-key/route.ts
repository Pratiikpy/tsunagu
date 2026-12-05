import { gateway, jsonError, requireUser } from "@/lib/server";

/**
 * Development chain only: the key of the dev chain's funded test account, so the browser can act as
 * the person's own wallet and the whole wallet-signing path (CCC, witnesses, submit) runs in tests.
 * It holds only dev-chain coins. Never served on testnet or mainnet.
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const key = process.env.DEV_FIXTURE_FUNDING_KEY;
  if (!gateway.dev || !key) return jsonError(404, "Not available");
  return Response.json({ key: key.startsWith("0x") ? key : `0x${key}` }, { headers: { "cache-control": "no-store" } });
}
