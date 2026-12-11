/**
 * Who may open a club post's file (ADR-224), against a real PostgreSQL: only a reader of that post,
 * a pass holder only for posts up to their month's end, never a file of another club, and a file
 * attaches to one post only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { schema } from "@tsunagu/db";

vi.mock("server-only", () => ({}));
const holder: { db: ReturnType<typeof drizzle<typeof schema>> | null } = { db: null };
vi.mock("../lib/server", () => ({ get db() { return holder.db; } }));

const ADMIN = process.env.DATABASE_URL ?? "postgres://tsunagu:tsunagu-dev-only@127.0.0.1:55432/tsunagu";
const NAME = `tsunagu_test_clubfiles_${Date.now()}`;
let admin: pg.Pool, pool: pg.Pool;
let f: typeof import("../lib/club-post-files");
let creator = "", club = "", otherClub = "";

async function upload(blockId: string, label: string): Promise<string> {
  const [a] = await holder.db!.insert(schema.mediaAssets).values({ userId: creator, blockId, kind: "file", storageKey: `k-${label}`, contentKeyId: "club-v1", bytes: 10, mime: "application/pdf", fileName: `${label}.pdf` }).returning();
  await holder.db!.insert(schema.clubPostKeys).values({ mediaAssetId: a!.id, blockId, sealedKey: `sealed-${label}` });
  return a!.id;
}

beforeAll(async () => {
  admin = new pg.Pool({ connectionString: ADMIN });
  await admin.query(`CREATE DATABASE ${NAME}`);
  pool = new pg.Pool({ connectionString: ADMIN.replace(/\/[^/]+$/, `/${NAME}`) });
  holder.db = drizzle(pool, { schema });
  await migrate(holder.db, { migrationsFolder: "../../packages/db/migrations" });
  const [u] = await holder.db.insert(schema.users).values({ handle: "club_maker" }).returning();
  creator = u!.id;
  const [a] = await holder.db.insert(schema.blocks).values({ userId: creator, type: "membership", position: 0, title: "Club", status: "live", config: {} }).returning();
  const [b] = await holder.db.insert(schema.blocks).values({ userId: creator, type: "membership", position: 1, title: "Other", status: "live", config: {} }).returning();
  club = a!.id; otherClub = b!.id;
  f = await import("../lib/club-post-files");
}, 60_000);
afterAll(async () => {
  await pool.end();
  await admin.query(`DROP DATABASE ${NAME}`);
  await admin.end();
});

describe("club post files", () => {
  it("attaches once, opens only for readers of that post, and never across clubs", async () => {
    const db = holder.db!;
    const fileId = await upload(club, "sketch");
    expect(await f.attachableFile(club, creator, fileId)).toBe(fileId);
    expect(await f.attachableFile(otherClub, creator, fileId)).toBeNull();
    // Not yet on a post: nobody can open it, not even a reader.
    expect(await f.readableFile(club, fileId, { read: true, as: "member", until: null })).toBeNull();

    const [post] = await db.insert(schema.clubPosts).values({ blockId: club, authorUserId: creator, body: "This month's sketch", mediaAssetId: fileId }).returning();
    expect(await f.attachableFile(club, creator, fileId)).toBeNull();
    expect(await f.readableFile(club, fileId, { read: true, as: "member", until: null })).toMatchObject({ sealedKey: "sealed-sketch", fileName: "sketch.pdf", mime: "application/pdf" });
    expect(await f.readableFile(club, fileId, { read: false, reason: "not-member" })).toBeNull();
    expect(await f.readableFile(otherClub, fileId, { read: true, as: "creator", until: null })).toBeNull();
    // A pass holder opens posts made up to the end of their month only.
    expect(await f.readableFile(club, fileId, { read: true, as: "pass", until: new Date(post!.createdAt.getTime() - 1000) })).toBeNull();
    expect(await f.readableFile(club, fileId, { read: true, as: "pass", until: new Date(post!.createdAt.getTime() + 1000) })).not.toBeNull();
  });

  it("refuses a file of another creator, or one with no key", async () => {
    const db = holder.db!;
    const [stranger] = await db.insert(schema.users).values({ handle: "club_stranger" }).returning();
    const fileId = await upload(club, "notes");
    expect(await f.attachableFile(club, stranger!.id, fileId)).toBeNull();
    const [bare] = await db.insert(schema.mediaAssets).values({ userId: creator, blockId: club, kind: "file", storageKey: "k-bare", contentKeyId: "v1", bytes: 1 }).returning();
    expect(await f.attachableFile(club, creator, bare!.id)).toBeNull();
    expect(await f.attachableFile(club, creator, "not-a-uuid")).toBeNull();
  });
});
