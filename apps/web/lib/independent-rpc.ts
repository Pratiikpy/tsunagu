/**
 * The public CKB node a pocket checks chain reads against (packages/pocket network.ts,
 * `independentCkbRpc`), so a compromised server can't feed it a false chain. The browser fetches it
 * directly, so the page's connect-src must allow its origin. The dev chain has none.
 */
const INDEPENDENT_RPC_ORIGIN: Record<string, string> = {
  testnet: "https://testnet.ckb.dev",
  mainnet: "https://mainnet.ckb.dev",
};

export function independentRpcOrigin(env: Record<string, string | undefined> = process.env): string | null {
  if (env.DEV_CHAIN === "true") return null;
  return INDEPENDENT_RPC_ORIGIN[env.CKB_NETWORK ?? "testnet"] ?? null;
}
