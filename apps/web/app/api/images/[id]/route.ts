import { and, eq, sql } from "drizzle-orm";
import { blocks, clubPosts, images } from "@tsunagu/db";
import { getImage } from "@/lib/media-store";
import { postAccess } from "@/lib/club-posts";
import { currentUser, db } from "@/lib/server";

/**
 * A page picture. Public and never changes (a new picture gets a new id), so it caches for a year.
 * A picture in a club's members-only post, and nowhere on the creator's public page, is for that
 * post's readers only (audit 06 follow-up, N5): it is served to whoever may read the club's posts and
 * never cached by a shared cache. A picture she also shows publicly (a shop photo) stays public.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await db.select({ mime: images.mime, userId: images.userId }).from(images).where(eq(images.id, id));
  if (!row) return new Response("Not found", { status: 404 });
  const posts = await db.select({ blockId: clubPosts.blockId }).from(clubPosts).where(eq(clubPosts.imageId, id));
  const [shown] = posts.length > 0
    ? await db.select({ id: blocks.id }).from(blocks).where(and(eq(blocks.userId, row.userId), sql`${blocks.config}::text like ${`%${id}%`}`)).limit(1)
    : [];
  const membersOnly = posts.length > 0 && !shown;
  if (membersOnly) {
    const viewer = await currentUser();
    let allowed = false;
    for (const p of posts) if ((await postAccess(p.blockId, viewer?.id ?? null)).read) { allowed = true; break; }
    if (!allowed) return new Response("Not found", { status: 404 });
  }
  const bytes = await getImage(id).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(bytes.slice().buffer, {
    headers: {
      "content-type": row.mime, "cache-control": membersOnly ? "private, no-store" : "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
    },
  });
}
