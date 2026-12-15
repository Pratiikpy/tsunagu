import { ccc } from "@ckb-ccc/core";
import { gateway, jsonError, pocketSettings, requireUser, rp } from "@/lib/server";

/**
 * A test wallet the browser can sign with, so the whole wallet path (CCC, witnesses, submit) runs in
 * automated tests: on the dev chain its funded account; on testnet, only when the operator lists QA
 * keys in QA_WALLET_KEYS (faucet-funded testnet keys, handed out in turn to each QA person).
 *
 * Never on mainnet. On an https (public) origin it also needs QA_TEST_WALLETS_PUBLIC=1, set on
 * purpose for a hosted QA round, because anyone who signs in there would get a funded testnet key.
 * Keys are handed out in turn: with more people than keys, two share one, so funding at the same
 * moment can conflict (QA runs are sequential; give each concurrent tester their own key).
 */
const assigned = new Map<string, string>();

/** Enough to fill the largest pocket choice (1,000 CKB) and pay the fee. */
const ENOUGH = 1_010n * 100_000_000n;

/**
 * The next key in turn that can still fill a pocket. The turn counter starts again whenever the
 * server restarts, so the first keys are handed out most; a drained key is skipped instead of being
 * handed to someone who then can't open their pocket. If none has enough, the fullest one.
 */
async function keyWithRoom(keys: string[], turn: number): Promise<string> {
  const client = ccc.ClientPublicTestnet.open({ urls: [process.env.CKB_RPC_URL ?? "https://testnet.ckb.dev/rpc"] }).value;
  let best: { key: string; balance: bigint } | null = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[(turn + i) % keys.length] as string;
    const balance = await new ccc.SignerCkbPrivateKey(client, key).getBalance().catch(() => 0n);
    if (balance >= ENOUGH) return key;
    if (!best || balance > best.balance) best = { key, balance };
  }
  return (best ?? { key: keys[0] as string }).key;
}

export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (gateway.dev && process.env.DEV_FIXTURE_FUNDING_KEY) {
    const key = process.env.DEV_FIXTURE_FUNDING_KEY;
    return Response.json({ key: key.startsWith("0x") ? key : `0x${key}` }, { headers: { "cache-control": "no-store" } });
  }
  const qa = (process.env.QA_WALLET_KEYS ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  if (pocketSettings.network === "mainnet" || qa.length === 0) return jsonError(404, "Not available");
  if (rp.origin.startsWith("https://") && process.env.QA_TEST_WALLETS_PUBLIC !== "1") return jsonError(404, "Not available");
  let key = assigned.get(user.id);
  if (!key) {
    key = await keyWithRoom(qa, assigned.size);
    assigned.set(user.id, key);
  }
  return Response.json({ key }, { headers: { "cache-control": "no-store" } });
}
