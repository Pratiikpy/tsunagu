import { gateway, jsonError, pocketSettings, requireUser } from "@/lib/server";

/**
 * A test wallet the browser can sign with, so the whole wallet path (CCC, witnesses, submit) runs in
 * automated tests: on the dev chain its funded account; on testnet, only when the operator lists QA
 * keys in QA_WALLET_KEYS (faucet-funded testnet keys, handed out in turn to each QA person). Never on mainnet, and never on a public deployment.
 */
const assigned = new Map<string, string>();

export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (gateway.dev && process.env.DEV_FIXTURE_FUNDING_KEY) {
    const key = process.env.DEV_FIXTURE_FUNDING_KEY;
    return Response.json({ key: key.startsWith("0x") ? key : `0x${key}` }, { headers: { "cache-control": "no-store" } });
  }
  const qa = (process.env.QA_WALLET_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  if (pocketSettings.network === "mainnet" || qa.length === 0) return jsonError(404, "Not available");
  let key = assigned.get(user.id);
  if (!key) {
    // In turn, round and round: QA runs are sequential, so two people never fund from one at once.
    key = qa[assigned.size % qa.length] as string;
    assigned.set(user.id, key);
  }
  return Response.json({ key }, { headers: { "cache-control": "no-store" } });
}
