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
import { passkeys, sessions, stepUpGrants, users, webauthnChallenges, type schema } from "@tsunagu/db";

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
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Sessions (audit 06, L10; ADR-210): a session ends after SESSION_IDLE_MS without use, and in any
 * case SESSION_TTL_MS after it began. Use slides the idle end forward, at most once a day.
 */
export const SESSION_TTL_MS = 30 * DAY_MS;
export const SESSION_IDLE_MS = 14 * DAY_MS;
/** How stale the idle end may get before a use moves it forward (one write a day at most). */
const SESSION_SLIDE_MS = DAY_MS;

/** When a session used now should end: the idle window from now, never past its absolute end. */
export function slidSessionEnd(createdAt: Date, now: Date): Date {
  return new Date(Math.min(createdAt.getTime() + SESSION_TTL_MS, now.getTime() + SESSION_IDLE_MS));
}

export class AuthError extends Error {
  constructor(public readonly code: "challenge" | "verification" | "unknown_credential" | "counter" | "handle", message: string) {
    super(message);
    this.name = "AuthError";
  }
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** What a WebAuthn challenge was issued for: an account, a sign-in, or a step-up of a signed-in person. */
type ChallengePurpose = "register" | "login" | "step_up";

async function saveChallenge(db: Db, challenge: string, purpose: ChallengePurpose, userId: string | null): Promise<void> {
  await db.insert(webauthnChallenges).values({ challenge, purpose, userId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) });
}

/** Delete-and-return makes a challenge single use even under concurrent requests. */
async function consumeChallenge(db: Db, challenge: string, purpose: ChallengePurpose): Promise<{ userId: string | null }> {
  const [row] = await db.delete(webauthnChallenges)
    .where(and(eq(webauthnChallenges.challenge, challenge), eq(webauthnChallenges.purpose, purpose), gt(webauthnChallenges.expiresAt, new Date())))
    .returning({ userId: webauthnChallenges.userId });
  if (!row) {
    throw new AuthError("challenge", "This sign-in request expired or was already used. Please try again.");
  }
  return { userId: row.userId };
}

function challengeOf(response: { response: { clientDataJSON: string } }): string {
  // clientDataJSON comes from the browser: anything that isn't base64url JSON is a refused answer,
  // never a server error (audit 06, L1).
  let clientData: { challenge?: unknown } | null;
  try {
    clientData = JSON.parse(isoBase64URL.toUTF8String(response.response.clientDataJSON)) as { challenge?: unknown } | null;
  } catch {
    throw new AuthError("verification", "The passkey response is malformed.");
  }
  if (typeof clientData?.challenge !== "string") {
    throw new AuthError("verification", "The passkey response is malformed.");
  }
  return clientData.challenge;
}

async function newSession(db: Db, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = slidSessionEnd(now, now);
  await db.insert(sessions).values({ userId, tokenHash: sha256(token), expiresAt, createdAt: now });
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

/**
 * How long a step-up grant can last. A pocket screen asks the passkey (with user verification) when
 * it opens, and keeps the grant in memory for that screen's recovery-kit saves (audit 06, M2): an
 * always-on helper may run for days, so the grant lives as long as the session it was made in (up
 * to that session's absolute end; signing out or the session lapsing ends it with it), and it only
 * counts on that same session. Attaching a pocket asks for a fresher one (STEP_UP_FRESH_MS).
 */
export const STEP_UP_TTL_MS = SESSION_TTL_MS;
/** A grant younger than this counts as a fresh passkey check, for attaching a pocket (audit 06, M1). */
export const STEP_UP_FRESH_MS = 10 * 60 * 1000;

/**
 * Step 1 of a step-up: options for `navigator.credentials.get`, limited to the signed-in person's own
 * passkeys and requiring user verification. The challenge is bound to that person.
 */
export async function beginStepUp(db: Db, rp: RelyingParty, userId: string): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const keys = await db.select({ id: passkeys.credentialId, transports: passkeys.transports }).from(passkeys).where(eq(passkeys.userId, userId));
  const options = await generateAuthenticationOptions({
    rpID: rp.id, userVerification: "required",
    allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports as never })),
  });
  await saveChallenge(db, options.challenge, "step_up", userId);
  return options;
}

/**
 * Step 2: verify that the signed-in person just used one of their own passkeys, with user
 * verification, on a challenge issued to them; then issue a grant (a random token whose hash only is
 * stored). A stolen session cookie alone can never produce one.
 */
export async function finishStepUp(db: Db, rp: RelyingParty, sessionToken: string | undefined, response: AuthenticationResponseJSON): Promise<{ token: string; expiresAt: Date }> {
  const [session] = sessionToken ? await db.select({ id: sessions.id, userId: sessions.userId, createdAt: sessions.createdAt }).from(sessions)
    .where(and(eq(sessions.tokenHash, sha256(sessionToken)), gt(sessions.expiresAt, new Date()))) : [];
  if (!session) throw new AuthError("challenge", "Please sign in again.");
  const userId = session.userId;
  const challenge = await consumeChallenge(db, challengeOf(response), "step_up");
  if (challenge.userId !== userId) throw new AuthError("challenge", "This passkey check was started for someone else. Please try again.");
  const [key] = await db.select().from(passkeys).where(and(eq(passkeys.credentialId, response.id), eq(passkeys.userId, userId)));
  if (!key) throw new AuthError("unknown_credential", "This passkey isn't one of yours.");
  const verified = await verifyAuthenticationResponse({
    response, expectedChallenge: () => true, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
    credential: { id: key.credentialId, publicKey: isoBase64URL.toBuffer(key.publicKey), counter: key.signCount, transports: key.transports as never },
  }).catch((e: unknown) => { throw new AuthError("verification", e instanceof Error ? e.message : "Passkey verification failed"); });
  if (!verified.verified) throw new AuthError("verification", "Passkey verification failed");
  const next = verified.authenticationInfo.newCounter;
  if (key.signCount > 0 && next <= key.signCount) throw new AuthError("counter", "This passkey's counter went backwards. It was refused for your safety.");
  await db.update(passkeys).set({ signCount: next }).where(eq(passkeys.id, key.id));
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Math.min(Date.now() + STEP_UP_TTL_MS, session.createdAt.getTime() + SESSION_TTL_MS));
  await db.insert(stepUpGrants).values({ userId, sessionId: session.id, tokenHash: sha256(token), expiresAt });
  return { token, expiresAt };
}

/**
 * When the person's step-up grant was made, if `token` is a live grant of theirs made in the session
 * this request comes with (`sessionToken`), and that session is live; null otherwise. A grant lifted
 * from one session is worth nothing in another (audit 06 follow-up, N8). Callers decide how fresh it
 * must be.
 */
export async function stepUpIssuedAt(db: Db, userId: string, token: string | null | undefined, sessionToken: string | null | undefined): Promise<Date | null> {
  if (!token || token.length > 100 || !sessionToken) return null;
  const now = new Date();
  const [g] = await db.select({ createdAt: stepUpGrants.createdAt }).from(stepUpGrants)
    .innerJoin(sessions, eq(sessions.id, stepUpGrants.sessionId))
    .where(and(eq(stepUpGrants.tokenHash, sha256(token)), eq(stepUpGrants.userId, userId), gt(stepUpGrants.expiresAt, now),
      eq(sessions.tokenHash, sha256(sessionToken)), gt(sessions.expiresAt, now)));
  return g?.createdAt ?? null;
}

/**
 * The signed-in user for a session cookie token, or null. A session in use has its idle end moved
 * forward (at most once a day), never past its absolute end (ADR-210).
 */
export async function userForSession(db: Db, token: string | undefined) {
  if (!token) return null;
  const now = new Date();
  const [row] = await db.select({ id: users.id, handle: users.handle, displayName: users.displayName, sessionId: sessions.id, createdAt: sessions.createdAt, expiresAt: sessions.expiresAt })
    .from(sessions).innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, now)));
  if (!row) return null;
  const next = slidSessionEnd(row.createdAt, now);
  if (next.getTime() - row.expiresAt.getTime() >= SESSION_SLIDE_MS) {
    await db.update(sessions).set({ expiresAt: next }).where(eq(sessions.id, row.sessionId));
  }
  return { id: row.id, handle: row.handle, displayName: row.displayName };
}

export async function endSession(db: Db, token: string | undefined): Promise<void> {
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

/** Housekeeping for the worker: drop expired challenges and sessions. */
export async function sweepExpired(db: Db): Promise<void> {
  const now = new Date();
  await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now));
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(stepUpGrants).where(lt(stepUpGrants.expiresAt, now));
}
