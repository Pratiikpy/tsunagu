import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import pg from "pg";
import { auditLog, paymentRequests, pockets, schema, users } from "@tsunagu/db";
import type { Gateway } from "@tsunagu/gateway";
import { createPayments, isConnected, tokenCipher } from "../src/index.js";

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_payments_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "../db/migrations" });
});
afterAll(async () => { await pool.end(); await admin.query(`DROP DATABASE ${NAME}`); await admin.end(); });

const KEY = "11".repeat(32);

/** A hub with a set of awake runtimes: evicting one puts it to sleep; any read wakes it again. */
function fakeGateway(awake: string[], failFor: Set<string> = new Set(), busyFor: Set<string> = new Set()) {
  const evicted: string[] = [];
  const running = new Set(awake);
  const gw = {
    listTenants: async () => ({ tenants: [...running].map((tenant_id) => ({ tenant_id, runtime_status: "active" })) }),
    evictTenant: async (id: string) => {
      if (failFor.has(id)) throw new Error("hub down");
      if (busyFor.has(id)) throw new Error(`lsp_evict_tenant: cannot evict tenant ${id}: hosted tenant runtime is busy`);
      running.delete(id); evicted.push(id); return {};
    },
  } as unknown as Gateway;
  return { gw, evicted, wake: (id: string) => running.add(id) };
}

async function pocketSeen(handle: string, lastSeenAt: Date | null) {
  const [u] = await db.insert(users).values({ handle, displayName: handle }).returning({ id: users.id });
  const [p] = await db.insert(pockets).values({ userId: u!.id, rootSignerPubkey: `root-${handle}`, tenantId: `tenant-${handle}`, lastSeenAt })
    .returning({ id: pockets.id });
  return { userId: u!.id, pocketId: p!.id };
}

describe("tenant token cipher", () => {
  test("round-trips and refuses a tampered or malformed token", () => {
    const c = tokenCipher(KEY);
    const sealed = c.encrypt("tenant-token");
    expect(c.decrypt(sealed)).toBe("tenant-token");
    expect(sealed).not.toContain("tenant-token");
    const [iv, tag, ct] = sealed.split(".");
    const flipped = Buffer.from(ct!, "base64url"); flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(() => c.decrypt([iv, tag, flipped.toString("base64url")].join("."))).toThrow();
    expect(() => c.decrypt("not-a-token")).toThrow();
  });
  test("refuses a key that is not 32 bytes", () => {
    expect(() => tokenCipher("abcd")).toThrow(/32 bytes/);
  });
});

describe("idle tenant sweep (driven by the hub's own list of awake runtimes)", () => {
  test("puts idle and never-seen pockets to sleep, leaves connected ones, and marks only what it evicted", async () => {
    const now = Date.now();
    const idle = await pocketSeen("idle_one", new Date(now - 20 * 60_000));
    const never = await pocketSeen("never_seen", null);
    const fresh = await pocketSeen("fresh_one", new Date(now - 30_000));
    const { gw, evicted } = fakeGateway(["tenant-idle_one", "tenant-never_seen", "tenant-fresh_one"]);
    const payments = createPayments({ db, gateway: gw, tokens: tokenCipher(KEY) });
    expect(await payments.sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 2, busy: 0, failed: 0 });
    expect(evicted.sort()).toEqual(["tenant-idle_one", "tenant-never_seen"]);
    const marked = async (id: string) => (await db.select().from(pockets).where(eq(pockets.id, id)))[0]!.tenantEvictedAt;
    expect(await marked(idle.pocketId)).not.toBeNull();
    expect(await marked(never.pocketId)).not.toBeNull();
    expect(await marked(fresh.pocketId)).toBeNull();
    // Asleep now: a second run has nothing to do.
    expect(await payments.sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 0, busy: 0, failed: 0 });
  });

  test("a runtime woken again by a background read is put back to sleep (the leak that filled the hub)", async () => {
    await pocketSeen("woken_one", new Date(Date.now() - 30 * 60_000));
    const hub = fakeGateway(["tenant-woken_one"]);
    const payments = createPayments({ db, gateway: hub.gw, tokens: tokenCipher(KEY) });
    expect((await payments.sweepIdleTenants(10 * 60_000)).evicted).toBe(1);
    hub.wake("tenant-woken_one");
    expect((await payments.sweepIdleTenants(10 * 60_000)).evicted).toBe(1);
    expect(hub.evicted).toEqual(["tenant-woken_one", "tenant-woken_one"]);
  });

  test("a runtime no pocket owns (a setup that never finished) is put to sleep", async () => {
    const hub = fakeGateway(["tenant-orphan"]);
    expect(await createPayments({ db, gateway: hub.gw, tokens: tokenCipher(KEY) }).sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 1, busy: 0, failed: 0 });
  });

  test("a hub failure is counted and the pocket is retried next run", async () => {
    const stuck = await pocketSeen("stuck_one", new Date(Date.now() - 60 * 60_000));
    const failing = createPayments({ db, gateway: fakeGateway(["tenant-stuck_one"], new Set(["tenant-stuck_one"])).gw, tokens: tokenCipher(KEY) });
    expect(await failing.sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 0, busy: 0, failed: 1 });
    const { gw, evicted } = fakeGateway(["tenant-stuck_one"]);
    expect(await createPayments({ db, gateway: gw, tokens: tokenCipher(KEY) }).sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 1, busy: 0, failed: 0 });
    expect(evicted).toEqual(["tenant-stuck_one"]);
    expect((await db.select().from(pockets).where(eq(pockets.id, stuck.pocketId)))[0]!.tenantEvictedAt).not.toBeNull();
  });
});

describe("busy runtimes", () => {
  test("a busy runtime is skipped without an error and evicted once it is free", async () => {
    await pocketSeen("busy_one", new Date(Date.now() - 60 * 60_000));
    const logged: string[] = [];
    const busyRun = createPayments({ db, gateway: fakeGateway(["tenant-busy_one"], new Set(), new Set(["tenant-busy_one"])).gw, tokens: tokenCipher(KEY), log: (e) => logged.push(e) });
    expect(await busyRun.sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 0, busy: 1, failed: 0 });
    expect(logged).toEqual([]);
    expect(await createPayments({ db, gateway: fakeGateway(["tenant-busy_one"]).gw, tokens: tokenCipher(KEY) }).sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 1, busy: 0, failed: 0 });
  });
  test("a runtime still delivering a payment is skipped the same way", async () => {
    await pocketSeen("delivering", new Date(Date.now() - 60 * 60_000));
    const gw = {
      listTenants: async () => ({ tenants: [{ tenant_id: "tenant-delivering", runtime_status: "active" }] }),
      evictTenant: async (id: string) => { throw new Error(`lsp_evict_tenant: tenant ${id} has unfinished hosted payment deliveries`); },
    } as unknown as Gateway;
    const logged: string[] = [];
    expect(await createPayments({ db, gateway: gw, tokens: tokenCipher(KEY), log: (e) => logged.push(e) }).sweepIdleTenants(10 * 60_000)).toEqual({ evicted: 0, busy: 1, failed: 0 });
    expect(logged).toEqual([]);
  });
});

describe("a waiting payment the hub gave up delivering", () => {
  async function waitingTreat(label: string, delivery: string) {
    const tokens = tokenCipher(KEY);
    const [payee] = await db.insert(users).values({ handle: `payee_${label}`, displayName: "payee" }).returning({ id: users.id });
    const [payer] = await db.insert(users).values({ handle: `payer_${label}`, displayName: "payer" }).returning({ id: users.id });
    // The creator is away (last seen an hour ago), so her invoice is not read; the payer's pocket is still in flight.
    await db.insert(pockets).values({ userId: payee!.id, rootSignerPubkey: `root-payee-${label}`, tenantId: `tenant-payee-${label}`, lastSeenAt: new Date(Date.now() - 3_600_000), tokenCiphertext: tokens.encrypt("payee-token") });
    await db.insert(pockets).values({ userId: payer!.id, rootSignerPubkey: `root-payer-${label}`, tenantId: `tenant-payer-${label}`, lastSeenAt: new Date(), tokenCiphertext: tokens.encrypt("payer-token") });
    const [req] = await db.insert(paymentRequests).values({
      payeeUserId: payee!.id, payerUserId: payer!.id, purpose: "tip", paymentHash: `0x${label.padEnd(64, "0")}`, invoiceAddress: "fibd1test", assetId: "ckb",
      assetAmount: 495_000_000n, kind: "instant", status: "waiting", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 5_000_000n, idempotencyKey: `idem-${label}`,
    }).returning({ id: paymentRequests.id });
    const gw = {
      tenant: async (method: string) => (method === "get_payment" ? { status: "Inflight" } : null),
      paymentDelivery: async () => ({ status: delivery, buffer_deadline: "0x1" }),
    } as unknown as Gateway;
    return { id: req!.id, payments: createPayments({ db, gateway: gw, tokens }) };
  }

  test("reads refunded from the hub's failed delivery, with the hub's record kept as evidence", async () => {
    const { id, payments } = await waitingTreat("aa", "failed");
    expect(await payments.reconcile(id)).toBe("refunded");
    expect((await db.select().from(paymentRequests).where(eq(paymentRequests.id, id)))[0]!.status).toBe("refunded");
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.subject, `payment_request:${id}`));
    expect((audit!.hubEvidence as { delivery: { status: string } }).delivery.status).toBe("failed");
  });

  test("stays waiting while the hub still holds it for her", async () => {
    const { id, payments } = await waitingTreat("bb", "deferred");
    expect(await payments.reconcile(id)).toBe("waiting");
  });
});

describe("a payment handed to a creator's runtime after her pocket went (QA area C, finding 1)", () => {
  test("reads waiting, with the time the payer's own payment expires as when it goes back", async () => {
    const tokens = tokenCipher(KEY);
    const [payee] = await db.insert(users).values({ handle: "payee_inflight", displayName: "payee" }).returning({ id: users.id });
    const [payer] = await db.insert(users).values({ handle: "payer_inflight", displayName: "payer" }).returning({ id: users.id });
    // She left without a word a minute ago: her runtime was still awake and took the payment in flight.
    await db.insert(pockets).values({ userId: payee!.id, rootSignerPubkey: "root-payee-inflight", tenantId: "tenant-payee-inflight", lastSeenAt: new Date(Date.now() - 60_000), tokenCiphertext: tokens.encrypt("payee-token") });
    await db.insert(pockets).values({ userId: payer!.id, rootSignerPubkey: "root-payer-inflight", tenantId: "tenant-payer-inflight", lastSeenAt: new Date(), tokenCiphertext: tokens.encrypt("payer-token") });
    const hash = `0x${"cd".repeat(32)}`;
    const [req] = await db.insert(paymentRequests).values({
      payeeUserId: payee!.id, payerUserId: payer!.id, purpose: "tip", paymentHash: hash, invoiceAddress: "fibd1test", assetId: "ckb",
      assetAmount: 495_000_000n, kind: "instant", status: "open", expiresAt: new Date(Date.now() + 3_600_000), platformFee: 5_000_000n, idempotencyKey: "idem-inflight",
    }).returning({ id: paymentRequests.id });
    const expiry = Date.UTC(2026, 11, 10, 0, 20, 59);
    const reads: string[] = [];
    const gw = {
      tenant: async (method: string, _p: unknown, token: string) => {
        reads.push(`${method}:${token}`);
        if (method === "get_payment") return { status: "Inflight" };
        if (method === "list_channels") return { channels: [{ pending_tlcs: [{ payment_hash: hash.toUpperCase().replace("0X", "0x"), expiry: `0x${expiry.toString(16)}` }] }] };
        return null;
      },
      // The hub's buffer deadline has passed; an in-flight delivery ignores it.
      paymentDelivery: async () => ({ status: "in_flight", buffer_deadline: "0x1" }),
    } as unknown as Gateway;
    const payments = createPayments({ db, gateway: gw, tokens });
    expect(await payments.reconcile(req!.id)).toBe("waiting");
    const [row] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, req!.id));
    expect(row!.lockExpiresAt?.getTime()).toBe(expiry);
    // Her sleeping runtime was never read (that would wake it), only the payer's.
    expect(reads.some((r) => r.endsWith(":payee-token"))).toBe(false);
  });
});

describe("connected window", () => {
  test("a pocket seen in the last 25 seconds counts as connected", () => {
    const now = Date.now();
    expect(isConnected({ lastSeenAt: new Date(now - 24_000) }, now)).toBe(true);
    expect(isConnected({ lastSeenAt: new Date(now - 26_000) }, now)).toBe(false);
    expect(isConnected({ lastSeenAt: null }, now)).toBe(false);
  });
});
