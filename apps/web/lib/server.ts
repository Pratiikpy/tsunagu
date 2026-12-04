import "server-only";
import { cookies } from "next/headers";
import { connect } from "@tsunagu/db";
import { SESSION_TTL_MS, userForSession, type RelyingParty } from "@tsunagu/auth";
import { createGateway } from "@tsunagu/gateway";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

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
};

/** Tenant tokens are encrypted at rest (AES-256-GCM, key from TOKEN_KEY, 32 bytes hex). */
function tokenKey(): Buffer {
  const key = Buffer.from(required("TOKEN_KEY"), "hex");
  if (key.length !== 32) throw new Error("TOKEN_KEY must be 32 bytes of hex");
  return key;
}
export function encryptToken(token: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const ct = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64url")).join(".");
}
export function decryptToken(sealed: string): string {
  const [iv, tag, ct] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  if (!iv || !tag || !ct) throw new Error("malformed token ciphertext");
  const d = createDecipheriv("aes-256-gcm", tokenKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
}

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
