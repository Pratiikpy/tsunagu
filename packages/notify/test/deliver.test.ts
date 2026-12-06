import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { pushSubscriptions, schema, users } from "@tsunagu/db";
import { deliver, MAX_PUSH_FAILURES, type Sender } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_notify_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

const message = { title: "t", body: "b", url: "/pocket", tag: "pay-1" };

async function subscriber(handle: string, endpoint: string, failures = 0) {
  const [u] = await db.insert(users).values({ handle }).returning();
  await db.insert(pushSubscriptions).values({ userId: u!.id, endpoint, p256dh: "k", auth: "a", failures });
  return u!.id;
}

describe("push delivery", () => {
  test("an unreachable endpoint counts a failure and is kept until it has failed many times in a row", async () => {
    const down: Sender = async () => { throw new TypeError("fetch failed"); };
    const id = await subscriber("down1", "https://push.example/down1");
    expect(await deliver(db, down, id, message)).toBe(0);
    expect((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, id)))[0]?.failures).toBe(1);
    const near = await subscriber("down2", "https://push.example/down2", MAX_PUSH_FAILURES - 1);
    await deliver(db, down, near, message);
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, near))).toHaveLength(0);
  });
  test("a gone subscription (410) is removed at once, and a success resets the count", async () => {
    const gone: Sender = async () => { throw Object.assign(new Error("gone"), { statusCode: 410 }); };
    const a = await subscriber("gone1", "https://push.example/gone1");
    await deliver(db, gone, a, message);
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, a))).toHaveLength(0);
    const ok: Sender = async () => undefined;
    const b = await subscriber("ok1", "https://push.example/ok1", 5);
    expect(await deliver(db, ok, b, message)).toBe(1);
    expect((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, b)))[0]?.failures).toBe(0);
  });
});
