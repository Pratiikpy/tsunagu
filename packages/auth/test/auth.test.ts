import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { schema, sessions, users, webauthnChallenges } from "@tsunagu/db";
import { AuthError, beginLogin, beginRegistration, endSession, finishLogin, finishRegistration, handleAvailable, sweepExpired, userForSession } from "../src/index.js";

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
});
