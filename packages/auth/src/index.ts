/**
 * Passkey sign-in (WebAuthn) and sessions. Framework-independent: the web app's route handlers
 * call these functions and only deal with cookies.
 *
 * - Challenges are stored server-side, expire after 5 minutes and are consumed on first use.
 * - Session cookies carry a random 256-bit token; the database stores only its SHA-256.
 * - Registration asks for the PRF extension, which unlocks the recovery kit (ADR-14).
 */
import { createHash, randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { and, eq, gt, lt } from "drizzle-orm";
import { validateHandle } from "@tsunagu/core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { passkeys, sessions, users, webauthnChallenges, type schema } from "@tsunagu/db";

type Db = NodePgDatabase<typeof schema>;

export interface RelyingParty {
  /** Shown by the platform's passkey prompt. */
  readonly name: string;
  /** The registrable domain, for example `tsunagu.example` (or `localhost` in development). */
  readonly id: string;
  /** The exact origin the browser reports, for example `https://tsunagu.example`. */
  readonly origin: string;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class AuthError extends Error {
  constructor(public readonly code: "challenge" | "verification" | "unknown_credential" | "counter" | "handle", message: string) {
    super(message);
    this.name = "AuthError";
  }
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

async function saveChallenge(db: Db, challenge: string, purpose: "register" | "login", userId: string | null): Promise<void> {
  await db.insert(webauthnChallenges).values({ challenge, purpose, userId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) });
}

/** Delete-and-return makes a challenge single use even under concurrent requests. */
async function consumeChallenge(db: Db, challenge: string, purpose: "register" | "login"): Promise<{ userId: string | null }> {
  const [row] = await db.delete(webauthnChallenges)
    .where(and(eq(webauthnChallenges.challenge, challenge), eq(webauthnChallenges.purpose, purpose), gt(webauthnChallenges.expiresAt, new Date())))
    .returning({ userId: webauthnChallenges.userId });
  if (!row) {
    throw new AuthError("challenge", "This sign-in request expired or was already used. Please try again.");
  }
  return { userId: row.userId };
}

function challengeOf(response: { response: { clientDataJSON: string } }): string {
  const clientData = JSON.parse(isoBase64URL.toUTF8String(response.response.clientDataJSON)) as { challenge?: unknown };
  if (typeof clientData.challenge !== "string") {
    throw new AuthError("verification", "The passkey response is malformed.");
  }
  return clientData.challenge;
}

async function newSession(db: Db, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ userId, tokenHash: sha256(token), expiresAt });
  return { token, expiresAt };
}

/** Step 1 of creating an account: options for `navigator.credentials.create`. */
export async function beginRegistration(db: Db, rp: RelyingParty, displayName: string): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: displayName || "Tsunagu",
    userDisplayName: displayName,
    userID: randomBytes(32),
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    extensions: { prf: {} } as never,
  });
  await saveChallenge(db, options.challenge, "register", null);
  return options;
}

/** Is this handle free to claim? Validation first, then the database. */
export async function handleAvailable(db: Db, handle: string): Promise<{ available: boolean; reason?: string }> {
  const check = validateHandle(handle);
  if (!check.ok) return { available: false, reason: check.reason };
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.handle, handle));
  return taken ? { available: false, reason: "Someone already has this name" } : { available: true };
}

/** Step 2: verify the new passkey, create the user with their handle, and sign them in. */
export async function finishRegistration(db: Db, rp: RelyingParty, response: RegistrationResponseJSON, profile: { displayName: string; handle: string | null }) {
  const { displayName, handle } = profile;
  if (handle !== null) {
    const check = validateHandle(handle);
    if (!check.ok) throw new AuthError("handle", check.reason);
  }
  await consumeChallenge(db, challengeOf(response), "register");
  const verified = await verifyRegistrationResponse({
    response, expectedChallenge: () => true, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
  }).catch((e: unknown) => { throw new AuthError("verification", e instanceof Error ? e.message : "Passkey verification failed"); });
  if (!verified.verified) {
    throw new AuthError("verification", "Passkey verification failed");
  }
  const { credential } = verified.registrationInfo;
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ displayName, handle }).returning({ id: users.id })
      .catch((e: unknown) => {
        // The unique index decides races between two people claiming the same name.
        if (String((e as { code?: string }).code) === "23505") throw new AuthError("handle", "Someone just claimed this name. Try another.");
        throw e;
      });
    if (!user) throw new Error("user insert returned nothing");
    await tx.insert(passkeys).values({
      userId: user.id, credentialId: credential.id, publicKey: isoBase64URL.fromBuffer(credential.publicKey),
      signCount: credential.counter, transports: credential.transports ?? [],
    });
    const session = await newSession(tx as unknown as Db, user.id);
    return { userId: user.id, ...session };
  });
}

/** Step 1 of signing in: options for `navigator.credentials.get` (any of the user's passkeys). */
export async function beginLogin(db: Db, rp: RelyingParty): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required" });
  await saveChallenge(db, options.challenge, "login", null);
  return options;
}

/** Step 2: verify the assertion, update the signature counter, start a session. */
export async function finishLogin(db: Db, rp: RelyingParty, response: AuthenticationResponseJSON) {
  await consumeChallenge(db, challengeOf(response), "login");
  const [key] = await db.select().from(passkeys).where(eq(passkeys.credentialId, response.id));
  if (!key) {
    throw new AuthError("unknown_credential", "This passkey is not registered here.");
  }
  const verified = await verifyAuthenticationResponse({
    response, expectedChallenge: () => true, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
    credential: { id: key.credentialId, publicKey: isoBase64URL.toBuffer(key.publicKey), counter: key.signCount, transports: key.transports as never },
  }).catch((e: unknown) => { throw new AuthError("verification", e instanceof Error ? e.message : "Passkey verification failed"); });
  if (!verified.verified) {
    throw new AuthError("verification", "Passkey verification failed");
  }
  const next = verified.authenticationInfo.newCounter;
  // A counter that does not increase (when the authenticator uses one) suggests a cloned key.
  if (key.signCount > 0 && next <= key.signCount) {
    throw new AuthError("counter", "This passkey's counter went backwards. Sign-in was refused for your safety.");
  }
  await db.update(passkeys).set({ signCount: next }).where(eq(passkeys.id, key.id));
  const session = await newSession(db, key.userId);
  return { userId: key.userId, ...session };
}

/** The signed-in user for a session cookie token, or null. */
export async function userForSession(db: Db, token: string | undefined) {
  if (!token) return null;
  const [row] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName })
    .from(sessions).innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())));
  return row ?? null;
}

export async function endSession(db: Db, token: string | undefined): Promise<void> {
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

/** Housekeeping for the worker: drop expired challenges and sessions. */
export async function sweepExpired(db: Db): Promise<void> {
  const now = new Date();
  await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now));
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
}
