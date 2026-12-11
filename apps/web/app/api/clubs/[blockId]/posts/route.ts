import { and, eq } from "drizzle-orm";
import { blocks, clubPosts, images } from "@tsunagu/db";
import { currentMemberIds, postAccess, postsFor } from "@/lib/club-posts";
import { attachableFile } from "@/lib/club-post-files";
import { pushTo } from "@/lib/push";
import { recordActivityFor } from "@/lib/activity";
import { db, jsonError, log, requireUser } from "@/lib/server";

const POST_MAX = 4000;
/** A creator posts a handful a day at most; more is a slip of the finger or a script. */
const POSTS_PER_DAY = 20;

/** The club's members-only posts, for whoever may read them (ADR-195). */
export async function GET(_request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const blockId = (await params).blockId;
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return jsonError(404, "No such club");
  const access = await postAccess(blockId, user.id);
  if (!access.read) return jsonError(403, access.reason === "lapsed" ? "Your month has ended. Renew to read the posts." : "Posts are for members of this club.");
  return Response.json({ posts: await postsFor(blockId, access) });
}

/** The creator posts to her members: text, and a picture and an encrypted file if she likes (ADR-224). Members are told. */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const blockId = (await params).blockId;
  if (!/^[0-9a-f-]{36}$/.test(blockId)) return jsonError(404, "No such club");
  const [club] = await db.select({ owner: blocks.userId, title: blocks.title }).from(blocks).where(and(eq(blocks.id, blockId), eq(blocks.type, "membership")));
  if (!club || club.owner !== user.id) return jsonError(404, "No such club");
  const body = (await request.json().catch(() => null)) as { body?: unknown; imageId?: unknown; fileId?: unknown } | null;
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  if (!text) return jsonError(400, "Write something for your members");
  if (text.length > POST_MAX) return jsonError(400, `Keep a post under ${POST_MAX + 1} characters`);
  let imageId: string | null = null;
  if (body?.imageId !== undefined && body.imageId !== null) {
    if (typeof body.imageId !== "string" || !/^[0-9a-f-]{36}$/.test(body.imageId)) return jsonError(400, "That picture can't be found");
    const [img] = await db.select({ id: images.id }).from(images).where(and(eq(images.id, body.imageId), eq(images.userId, user.id)));
    if (!img) return jsonError(400, "That picture can't be found");
    imageId = img.id;
  }
  let mediaAssetId: string | null = null;
  if (body?.fileId !== undefined && body.fileId !== null) {
    mediaAssetId = typeof body.fileId === "string" ? await attachableFile(blockId, user.id, body.fileId) : null;
    if (!mediaAssetId) return jsonError(400, "That file can't be found. Attach it again.");
  }
  const today = await db.select({ id: clubPosts.id, at: clubPosts.createdAt }).from(clubPosts).where(eq(clubPosts.authorUserId, user.id));
  if (today.filter((p) => p.at.getTime() > Date.now() - 86_400_000).length >= POSTS_PER_DAY) return jsonError(429, `At most ${POSTS_PER_DAY} posts a day`);
  const [post] = await db.insert(clubPosts).values({ blockId, authorUserId: user.id, body: text, imageId, mediaAssetId }).returning();
  if (!post) return jsonError(500, "The post couldn't be saved. Try again.");
  // Tell the members now; a failed push never undoes the post.
  const handle = user.handle ?? "";
  const message = { title: `New in ${club.title.trim() || "your club"}`, body: text.slice(0, 120), url: `/${handle}/club?b=${blockId}`, tag: `club-post-${blockId}` };
  for (const memberId of await currentMemberIds(blockId)) {
    await recordActivityFor(memberId, "club.post", post.id, message).catch((e: unknown) => log.error("club_post_activity_failed", { error: String(e) }));
    await pushTo(memberId, message).catch((e: unknown) => log.error("club_post_push_failed", { error: String(e) }));
  }
  return Response.json({ id: post.id }, { status: 201 });
}

export const dynamic = "force-dynamic";
