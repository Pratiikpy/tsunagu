import "server-only";
import { cookies } from "next/headers";
import { connect } from "@tsunagu/db";
import { SESSION_TTL_MS, userForSession, type RelyingParty } from "@tsunagu/auth";
import { createGateway } from "@tsunagu/gateway";
import { createOracle } from "@tsunagu/oracle";
import { createPayments, tokenCipher } from "@tsunagu/payments";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const globalForDb = globalThis as unknown as { tsunaguDb?: ReturnType<typeof connect> };
export const db = (globalForDb.tsunaguDb ??= connect(required("DATABASE_URL"))).db;

export const rp: RelyingParty = { name: "Tsunagu", id: required("RP_ID"), origin: required("RP_ORIGIN") };

export const SESSION_COOKIE = "tsunagu_session";

export async function setSession(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: rp.origin.startsWith("https://"), path: "/", expires: expiresAt, maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function currentUser() {
  return userForSession(db, (await cookies()).get(SESSION_COOKIE)?.value);
}

/** Uniform JSON errors: the message is safe to show; internals are never leaked. */
export function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

const globalForGateway = globalThis as unknown as { tsunaguGateway?: ReturnType<typeof createGateway> };
export const gateway = (globalForGateway.tsunaguGateway ??= createGateway({
  hubRpcUrl: required("HUB_RPC_URL"),
  operatorToken: required("LSP_OPERATOR_TOKEN"),
  ckbRpcUrl: required("CKB_RPC_URL"),
  devChain: process.env.DEV_CHAIN === "true",
  ...(process.env.DEV_FIXTURE_RPC_URL ? { devFixtureRpcUrl: process.env.DEV_FIXTURE_RPC_URL } : {}),
  ...(process.env.DEV_FIXTURE_FUNDING_KEY ? { devFixtureFundingKey: process.env.DEV_FIXTURE_FUNDING_KEY } : {}),
}));

/** Public settings the pocket needs in the browser. */
export const pocketSettings = {
  lspNodeId: required("LSP_NODE_ID"),
  platformFeeBasisPoints: Number(process.env.PLATFORM_FEE_BP ?? "100"),
  devChain: process.env.DEV_CHAIN === "true",
  /** The CKB network wallets fund pockets on. */
  network: (process.env.DEV_CHAIN === "true" ? "dev" : process.env.CKB_NETWORK === "mainnet" ? "mainnet" : "testnet") as "dev" | "testnet" | "mainnet",
  /** Fiber invoice currency for the chain: Fibd (dev), Fibt (testnet), Fibb (mainnet). */
  invoiceCurrency: process.env.DEV_CHAIN === "true" ? "Fibd" : process.env.CKB_NETWORK === "mainnet" ? "Fibb" : "Fibt",
  testWallet: process.env.DEV_CHAIN === "true" || (process.env.CKB_NETWORK !== "mainnet" && Boolean(process.env.QA_WALLET_KEYS)),
};

/** Tenant tokens are encrypted at rest (AES-256-GCM, key from TOKEN_KEY, 32 bytes hex). */
const tokens = tokenCipher(required("TOKEN_KEY"));
export const encryptToken = (token: string): string => tokens.encrypt(token);
export const decryptToken = (sealed: string): string => tokens.decrypt(sealed);
/** Signed-in user or a 401 response. */
export async function requireUser() {
  const user = await currentUser();
  return user ? { user, error: null } : { user: null, error: jsonError(401, "Please sign in") };
}

/** Structured server log lines (one JSON object per line on stderr). */
export const log = {
  error(event: string, detail: Record<string, unknown>): void {
    process.stderr.write(`${JSON.stringify({ level: "error", event, at: new Date().toISOString(), ...detail })}
`);
  },
};

/** Payment bookkeeping shared with the worker (packages/payments). */
export const payments = createPayments({ db, gateway, tokens, log: (event, detail) => log.error(event, detail) });

/** Tsunagu's oracle (ADR-5): signs that a group order filled. Its key stays in the native binary. */
export const oracle = createOracle({ bin: required("ORACLE_BIN"), state: required("ORACLE_STATE"), secret: required("TSUNAGU_ORACLE_SECRET") });
