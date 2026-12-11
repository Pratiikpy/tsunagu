import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { connect } from "@tsunagu/db";
import { SESSION_TTL_MS, userForSession, type RelyingParty } from "@tsunagu/auth";
import { createGateway } from "@tsunagu/gateway";
import { createOracle } from "@tsunagu/oracle";
import { cchLightningPayer, createPayments, tokenCipher } from "@tsunagu/payments";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

/** Settings the server cannot run without; instrumentation.ts checks them when the server starts. */
export const REQUIRED_SETTINGS = ["DATABASE_URL", "RP_ID", "RP_ORIGIN", "HUB_RPC_URL", "LSP_OPERATOR_TOKEN", "CKB_RPC_URL", "LSP_NODE_ID", "TOKEN_KEY", "ORACLE_BIN", "ORACLE_STATE", "TSUNAGU_ORACLE_SECRET"] as const;

/**
 * Made on first use, not at import: `next build` loads these modules without the deployment's
 * secrets (the Docker build has none), and every page that reads them renders per request.
 */
function lazy<T extends object>(make: () => T): T {
  let made: T | undefined;
  const real = () => (made ??= make());
  return new Proxy({} as T, {
    get(_t, key) {
      const target = real();
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
    has: (_t, key) => Reflect.has(real(), key),
    ownKeys: () => Reflect.ownKeys(real()),
    getOwnPropertyDescriptor: (_t, key) => {
      const d = Reflect.getOwnPropertyDescriptor(real(), key);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}

const globalForDb = globalThis as unknown as { tsunaguDb?: ReturnType<typeof connect> };
const database = () => (globalForDb.tsunaguDb ??= connect(required("DATABASE_URL")));
export const db = lazy(() => database().db);
/** The pool behind `db`, for work that needs a connection of its own (a session lock, ADR-200). */
export const dbPool = (): ReturnType<typeof connect>["pool"] => database().pool;

export const rp: RelyingParty = {
  name: "Tsunagu",
  get id() { return required("RP_ID"); },
  get origin() { return required("RP_ORIGIN"); },
};

/** The session cookie's name before ADR-210, still read so nobody is signed out by the change. */
export const LEGACY_SESSION_COOKIE = "tsunagu_session";

/**
 * The session cookie's name. On https it carries the `__Host-` prefix, which the browser accepts only
 * when it is Secure, has Path=/ and no Domain: no subdomain or plain-http page can set or shadow it
 * (audit 06, L10; ADR-210). A local http server keeps the plain name.
 */
export function sessionCookieName(): string {
  return rp.origin.startsWith("https://") ? "__Host-tsunagu_session" : LEGACY_SESSION_COOKIE;
}

/** The session token this request carries, under the current name or the one before it. */
export async function sessionToken(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(sessionCookieName())?.value ?? jar.get(LEGACY_SESSION_COOKIE)?.value;
}

/**
 * Set the session cookie. It lives as long as the session can (SESSION_TTL_MS); the server ends the
 * session sooner when it goes unused (SESSION_IDLE_MS), so the cookie's own expiry is only the cap.
 */
export async function setSession(token: string): Promise<void> {
  const jar = await cookies();
  jar.set(sessionCookieName(), token, {
    httpOnly: true, sameSite: "lax", secure: rp.origin.startsWith("https://"), path: "/", maxAge: SESSION_TTL_MS / 1000,
  });
  if (sessionCookieName() !== LEGACY_SESSION_COOKIE) jar.delete(LEGACY_SESSION_COOKIE);
}

/** Forget the session cookie, under either name. */
export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(sessionCookieName());
  jar.delete(LEGACY_SESSION_COOKIE);
}

/**
 * The signed-in person, read once per request: a screen's layout (the creator frame's sidebar) and
 * the screen itself share one read.
 */
export const currentUser = cache(async () => userForSession(db, await sessionToken()));

/** Uniform JSON errors: the message is safe to show; internals are never leaked. */
export function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

const globalForGateway = globalThis as unknown as { tsunaguGateway?: ReturnType<typeof createGateway> };
export const gateway = lazy(() => (globalForGateway.tsunaguGateway ??= createGateway({
  hubRpcUrl: required("HUB_RPC_URL"),
  operatorToken: required("LSP_OPERATOR_TOKEN"),
  ckbRpcUrl: required("CKB_RPC_URL"),
  devChain: process.env.DEV_CHAIN === "true",
  ...(process.env.DEV_FIXTURE_RPC_URL ? { devFixtureRpcUrl: process.env.DEV_FIXTURE_RPC_URL } : {}),
  ...(process.env.DEV_FIXTURE_FUNDING_KEY ? { devFixtureFundingKey: process.env.DEV_FIXTURE_FUNDING_KEY } : {}),
  // An away payee whose runtime can't be put to sleep: the race ADR-157 describes, logged every time.
  onEvictRefused: (tenantId, message) => log.error("evict_refused_payee_awake", { tenantId, error: message }),
})));

/** Public settings the pocket needs in the browser. */
/** A CKB script as Fiber's RPC takes it. */
export interface ChainScript { code_hash: string; hash_type: "type" | "data" | "data1" | "data2"; args: string }

/**
 * RUSD's xUDT type script on this network. Testnet: the Stable++ script from Fiber's own testnet
 * config (v0.11.0-rc2 `config/testnet/config.yml`). The dev chain has no RUSD, so it names its
 * test xUDT in RUSD_TYPE_SCRIPT. Mainnet RUSD is not configured (not verified), so it is off there.
 */
const TESTNET_RUSD: ChainScript = {
  code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a", hash_type: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
};
function rusdTypeScript(): ChainScript | null {
  // The override names the dev chain's own test token, so only the dev chain reads it: a testnet
  // app started beside a dev .env.local must never advertise the dev token as RUSD.
  const raw = process.env.DEV_CHAIN === "true" ? process.env.RUSD_TYPE_SCRIPT : undefined;
  if (raw) {
    const s = JSON.parse(raw) as ChainScript;
    if (!/^0x[0-9a-f]{64}$/.test(s.code_hash) || !["type", "data", "data1", "data2"].includes(s.hash_type) || !/^0x([0-9a-f]{2})*$/.test(s.args)) throw new Error("RUSD_TYPE_SCRIPT is not a script");
    return s;
  }
  if (process.env.DEV_CHAIN === "true" || process.env.CKB_NETWORK === "mainnet") return null;
  return TESTNET_RUSD;
}

/** A CKB script from an operator setting, checked for shape; throws naming the setting. */
function scriptSetting(name: string, raw: string): ChainScript {
  let s: ChainScript;
  try { s = JSON.parse(raw) as ChainScript; } catch { throw new Error(`${name} is not JSON`); }
  if (!/^0x[0-9a-f]{64}$/.test(s.code_hash) || !["type", "data", "data1", "data2"].includes(s.hash_type) || !/^0x([0-9a-f]{2})*$/.test(s.args)) throw new Error(`${name} is not a script`);
  return { code_hash: s.code_hash, hash_type: s.hash_type, args: s.args };
}

/**
 * Wrapped BTC (wBTC) on this network: what Fiber's Cross-Chain Hub pays a pocket when a fan pays
 * with Lightning (PLAN 10.1). Set by the operator in WBTC_TYPE_SCRIPT (the exact xUDT script the
 * CCH node's `wrapped_btc_type_script` names); off when unset. Never on mainnet: no mainnet wrapped
 * BTC is documented (research/cch-spike/FINDINGS.md).
 */
function wbtcTypeScript(): ChainScript | null {
  const raw = process.env.WBTC_TYPE_SCRIPT?.trim();
  if (!raw || process.env.CKB_NETWORK === "mainnet") return null;
  return scriptSetting("WBTC_TYPE_SCRIPT", raw);
}

export const pocketSettings = {
  get lspNodeId() { return required("LSP_NODE_ID"); },
  platformFeeBasisPoints: Number(process.env.PLATFORM_FEE_BP ?? "100"),
  devChain: process.env.DEV_CHAIN === "true",
  /** The CKB network wallets fund pockets on. */
  network: (process.env.DEV_CHAIN === "true" ? "dev" : process.env.CKB_NETWORK === "mainnet" ? "mainnet" : "testnet") as "dev" | "testnet" | "mainnet",
  /** RUSD's type script here, or null where RUSD isn't available (then everything is in CKB). */
  rusd: rusdTypeScript(),
  /** wBTC's type script here, or null where Lightning payments aren't set up. */
  get wbtc() { return wbtcTypeScript(); },
  /** Fiber invoice currency for the chain: Fibd (dev), Fibt (testnet), Fibb (mainnet). */
  invoiceCurrency: process.env.DEV_CHAIN === "true" ? "Fibd" : process.env.CKB_NETWORK === "mainnet" ? "Fibb" : "Fibt",
  testWallet: process.env.DEV_CHAIN === "true" || (process.env.CKB_NETWORK !== "mainnet" && Boolean(process.env.QA_WALLET_KEYS)
    && (!(process.env.RP_ORIGIN ?? "").startsWith("https://") || process.env.QA_TEST_WALLETS_PUBLIC === "1")),
};

/** Tenant tokens are encrypted at rest (AES-256-GCM, key from TOKEN_KEY, 32 bytes hex). */
const tokens = lazy(() => tokenCipher(required("TOKEN_KEY")));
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
  /**
   * A `.catch` for best-effort work that must not fail its caller but must not vanish either
   * (audit 05, P3: swallowed errors): the failure is logged under `event` with `detail`.
   */
  failed(event: string, detail: Record<string, unknown> = {}): (e: unknown) => void {
    return (e) => log.error(event, { ...detail, error: e instanceof Error ? e.message : String(e) });
  },
};

/** Payment bookkeeping shared with the worker (packages/payments). */
export const payments = lazy(() => createPayments({ db, gateway, tokens, log: (event, detail) => log.error(event, detail),
  // A Lightning payment's payer is the Cross-Chain Hub (PLAN 10.1): its order is read as the payer's side.
  lightningPayer: cchLightningPayer(process.env) }));

/** Tsunagu's oracle (ADR-5): signs that a group order filled. Its key stays in the native binary. */
export const oracle = lazy(() => createOracle({ bin: required("ORACLE_BIN"), state: required("ORACLE_STATE"), secret: required("TSUNAGU_ORACLE_SECRET") }));
