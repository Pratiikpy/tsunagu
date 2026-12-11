import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { schema, sessions, stepUpGrants, users, webauthnChallenges } from "@tsunagu/db";
import { AuthError, SESSION_IDLE_MS, SESSION_TTL_MS, slidSessionEnd, beginLogin, beginRegistration, beginStepUp, endSession, finishLogin, finishRegistration, finishStepUp, handleAvailable, stepUpIssuedAt, sweepExpired, userForSession } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_auth_${Date.now()}`;
const RP = { name: "Tsunagu", id: "localhost", origin: "http://localhost:3000" };
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

const fakeAssertion = (challenge: string, id = "unknown-credential") => ({
  id, rawId: id, type: "public-key" as const, clientExtensionResults: {},
  response: { clientDataJSON: Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: RP.origin })).toString("base64url"),
    authenticatorData: "", signature: "" },
});

describe("passkey sign-in server side", () => {
  test("registration options require a discoverable, user-verified passkey and ask for PRF", async () => {
    const o = await beginRegistration(db, RP, "Mika");
    expect(o.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    expect(o.extensions).toHaveProperty("prf");
    expect(o.rp).toEqual({ name: "Tsunagu", id: "localhost" });
  });

  test("a login challenge works once: the first use reaches credential lookup, a replay is refused", async () => {
    const o = await beginLogin(db, RP);
    const first = await finishLogin(db, RP, fakeAssertion(o.challenge) as never).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(AuthError);
    expect((first as AuthError).code).toBe("unknown_credential");
    const replay = await finishLogin(db, RP, fakeAssertion(o.challenge) as never).catch((e: unknown) => e);
    expect((replay as AuthError).code).toBe("challenge");
  });

  test("a made-up challenge is refused", async () => {
    const r = await finishLogin(db, RP, fakeAssertion("not-issued") as never).catch((e: unknown) => e);
    expect((r as AuthError).code).toBe("challenge");
  });

  test("an expired challenge is refused and swept", async () => {
    const o = await beginLogin(db, RP);
    await db.update(webauthnChallenges).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(webauthnChallenges.challenge, o.challenge));
    const r = await finishLogin(db, RP, fakeAssertion(o.challenge) as never).catch((e: unknown) => e);
    expect((r as AuthError).code).toBe("challenge");
    await sweepExpired(db);
    const left = await db.select().from(webauthnChallenges).where(eq(webauthnChallenges.challenge, o.challenge));
    expect(left).toHaveLength(0);
  });

  test("handle availability: format, reserved names and names already taken", async () => {
    await db.insert(users).values({ handle: "hana" });
    expect(await handleAvailable(db, "hana")).toMatchObject({ available: false });
    expect(await handleAvailable(db, "admin")).toMatchObject({ available: false });
    expect(await handleAvailable(db, "Hana!")).toMatchObject({ available: false });
    expect(await handleAvailable(db, "hana_2")).toEqual({ available: true });
  });

  test("registration refuses an invalid handle before touching the challenge", async () => {
    const o = await beginRegistration(db, RP, "X");
    const r = await finishRegistration(db, RP, { id: "x", rawId: "x", type: "public-key", clientExtensionResults: {},
      response: { clientDataJSON: Buffer.from(JSON.stringify({ challenge: o.challenge })).toString("base64url"), attestationObject: "" } } as never,
      { displayName: "X", handle: "Bad Name" }).catch((e: unknown) => e);
    expect((r as AuthError).code).toBe("handle");
    const left = await db.select().from(webauthnChallenges).where(eq(webauthnChallenges.challenge, o.challenge));
    expect(left).toHaveLength(1);
  });

  test("sessions: only the token's hash is stored; lookup, expiry and sign-out work", async () => {
    const [u] = await db.insert(users).values({ displayName: "Session test" }).returning();
    const { createHash, randomBytes } = await import("node:crypto");
    const token = randomBytes(32).toString("base64url");
    await db.insert(sessions).values({ userId: u!.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60000) });
    expect((await userForSession(db, token))?.id).toBe(u!.id);
    expect(await userForSession(db, token + "x")).toBeNull();
    expect(await userForSession(db, undefined)).toBeNull();
    const stored = await db.select().from(sessions).where(eq(sessions.userId, u!.id));
    expect(stored[0]!.tokenHash).not.toContain(token);
    await endSession(db, token);
    expect(await userForSession(db, token)).toBeNull();
  });

  test("a clientDataJSON that isn't JSON is a refused answer, not a server error (audit 06, L1)", async () => {
    const junk = { ...fakeAssertion("x"), response: { clientDataJSON: Buffer.from("notjson").toString("base64url"), authenticatorData: "", signature: "" } };
    const r = await finishLogin(db, RP, junk as never).catch((e: unknown) => e);
    expect(r).toBeInstanceOf(AuthError);
    expect((r as AuthError).code).toBe("verification");
  });
});

describe("step-up: a fresh passkey check of the signed-in person (audit 06, M1 and M2)", () => {
  async function signedIn(name: string) {
    const [u] = await db.insert(users).values({ displayName: name }).returning();
    const { createHash, randomBytes } = await import("node:crypto");
    const token = randomBytes(32).toString("base64url");
    const [s] = await db.insert(sessions).values({ userId: u!.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60_000) }).returning();
    return { userId: u!.id, token, sessionId: s!.id };
  }

  test("a stolen session alone has no grant: none is live until a check is passed", async () => {
    const a = await signedIn("Stepper A");
    expect(await stepUpIssuedAt(db, a.userId, undefined, a.token)).toBeNull();
    expect(await stepUpIssuedAt(db, a.userId, "made-up", a.token)).toBeNull();
  });

  test("a check's challenge is bound to the person it was issued to", async () => {
    const a = await signedIn("Stepper B");
    const b = await signedIn("Stepper C");
    const o = await beginStepUp(db, RP, a.userId);
    const r = await finishStepUp(db, RP, b.token, fakeAssertion(o.challenge) as never).catch((e: unknown) => e);
    expect((r as AuthError).code).toBe("challenge");
  });

  test("a check needs a live session, and someone else's passkey is refused", async () => {
    const a = await signedIn("Stepper D");
    const o = await beginStepUp(db, RP, a.userId);
    expect(((await finishStepUp(db, RP, "not-a-session", fakeAssertion(o.challenge) as never).catch((e: unknown) => e)) as AuthError).code).toBe("challenge");
    const o2 = await beginStepUp(db, RP, a.userId);
    expect(((await finishStepUp(db, RP, a.token, fakeAssertion(o2.challenge) as never).catch((e: unknown) => e)) as AuthError).code).toBe("unknown_credential");
  });

  test("a grant is honoured for its person only, and ends with the session it was made in", async () => {
    const a = await signedIn("Stepper E");
    const b = await signedIn("Stepper F");
    const { createHash } = await import("node:crypto");
    await db.insert(stepUpGrants).values({ userId: a.userId, sessionId: a.sessionId, tokenHash: createHash("sha256").update("grant-e").digest("hex"), expiresAt: new Date(Date.now() + 60_000) });
    expect(await stepUpIssuedAt(db, a.userId, "grant-e", a.token)).toBeInstanceOf(Date);
    expect(await stepUpIssuedAt(db, b.userId, "grant-e", b.token)).toBeNull();
    await endSession(db, a.token);
    expect(await stepUpIssuedAt(db, a.userId, "grant-e", a.token)).toBeNull();
  });

  test("a grant counts only in the session it was made in, not another session of the same person (follow-up N8)", async () => {
    const a = await signedIn("Stepper G");
    const { createHash, randomBytes } = await import("node:crypto");
    const other = randomBytes(32).toString("base64url");
    await db.insert(sessions).values({ userId: a.userId, tokenHash: createHash("sha256").update(other).digest("hex"), expiresAt: new Date(Date.now() + 60_000) });
    await db.insert(stepUpGrants).values({ userId: a.userId, sessionId: a.sessionId, tokenHash: createHash("sha256").update("grant-g").digest("hex"), expiresAt: new Date(Date.now() + 60_000) });
    expect(await stepUpIssuedAt(db, a.userId, "grant-g", a.token)).toBeInstanceOf(Date);
    expect(await stepUpIssuedAt(db, a.userId, "grant-g", other)).toBeNull();
    expect(await stepUpIssuedAt(db, a.userId, "grant-g", undefined)).toBeNull();
  });

  test("a grant stops counting once its session has lapsed, even before the grant's own end", async () => {
    const a = await signedIn("Stepper H");
    const { createHash } = await import("node:crypto");
    await db.insert(stepUpGrants).values({ userId: a.userId, sessionId: a.sessionId, tokenHash: createHash("sha256").update("grant-h").digest("hex"), expiresAt: new Date(Date.now() + 3_600_000) });
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.id, a.sessionId));
    expect(await stepUpIssuedAt(db, a.userId, "grant-h", a.token)).toBeNull();
  });
});

describe("session lifetime (audit 06, L10; ADR-210)", () => {
  const DAY = 24 * 3_600_000;
  test("a session ends after two idle weeks, and never later than 30 days after it began", () => {
    const start = new Date("2026-12-01T00:00:00Z");
    expect(slidSessionEnd(start, start).getTime()).toBe(start.getTime() + SESSION_IDLE_MS);
    const day20 = new Date(start.getTime() + 20 * DAY);
    expect(slidSessionEnd(start, day20).getTime()).toBe(start.getTime() + SESSION_TTL_MS);
  });

  test("use moves the idle end forward, at most once a day, never past the absolute end", async () => {
    const [u] = await db.insert(users).values({ displayName: "Slider" }).returning();
    const { createHash, randomBytes } = await import("node:crypto");
    const token = randomBytes(32).toString("base64url");
    const createdAt = new Date(Date.now() - 5 * DAY);
    const stale = new Date(Date.now() + 3 * DAY);
    const [s] = await db.insert(sessions).values({ userId: u!.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: stale, createdAt }).returning();
    expect((await userForSession(db, token))?.id).toBe(u!.id);
    const [after] = await db.select().from(sessions).where(eq(sessions.id, s!.id));
    expect(after!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 13 * DAY);
    expect(after!.expiresAt.getTime()).toBeLessThanOrEqual(createdAt.getTime() + SESSION_TTL_MS);
    const old = new Date(Date.now() - 29 * DAY);
    const t2 = randomBytes(32).toString("base64url");
    const [s2] = await db.insert(sessions).values({ userId: u!.id, tokenHash: createHash("sha256").update(t2).digest("hex"), expiresAt: new Date(Date.now() + DAY / 2), createdAt: old }).returning();
    await userForSession(db, t2);
    const [capped] = await db.select().from(sessions).where(eq(sessions.id, s2!.id));
    expect(capped!.expiresAt.getTime()).toBeLessThanOrEqual(old.getTime() + SESSION_TTL_MS);
  });

  test("an idle session is refused once its idle end has passed", async () => {
    const [u] = await db.insert(users).values({ displayName: "Idler" }).returning();
    const { createHash, randomBytes } = await import("node:crypto");
    const token = randomBytes(32).toString("base64url");
    await db.insert(sessions).values({ userId: u!.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 15 * DAY) });
    expect(await userForSession(db, token)).toBeNull();
  });
});
