import "server-only";
import { cookies } from "next/headers";
import { connect } from "@tsunagu/db";
import { SESSION_TTL_MS, userForSession, type RelyingParty } from "@tsunagu/auth";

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
