import { count, eq } from "drizzle-orm";
import { images } from "@tsunagu/db";
import { putImage } from "@/lib/media-store";
import { readCapped } from "@/lib/upload-stream";
import { db, jsonError, requireUser } from "@/lib/server";

/** The browser shrinks pictures to 1200 px before sending; this leaves room for a detailed one. */
const IMAGE_MAX_BYTES = 1_500_000;
const IMAGES_PER_CREATOR = 300;

/** What the bytes really are, from their first bytes (the declared type is not trusted). */
function sniff(b: Uint8Array): "image/webp" | "image/jpeg" | null {
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}

/** Upload a picture for the creator's page (shop photo or unlock cover). Body: the image bytes. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (Number(request.headers.get("content-length") ?? 0) > IMAGE_MAX_BYTES) return jsonError(413, "That picture is too big. Pick a smaller one");
  // Read under the cap, never whole: a body with no declared length is held to it too (audit 06 follow-up, N3).
  const bytes = await readCapped(request.body, IMAGE_MAX_BYTES).catch(() => new Uint8Array(0));
  if (bytes === null) return jsonError(413, "That picture is too big. Pick a smaller one");
  if (bytes.length === 0) return jsonError(400, "No picture was sent");
  const mime = sniff(bytes);
  if (!mime) return jsonError(415, "Use a photo (JPEG or WebP)");
  const [mine] = await db.select({ n: count() }).from(images).where(eq(images.userId, user.id));
  if ((mine?.n ?? 0) >= IMAGES_PER_CREATOR) return jsonError(429, `You have ${IMAGES_PER_CREATOR} pictures already`);
  const [row] = await db.insert(images).values({ userId: user.id, mime, bytes: bytes.length }).returning({ id: images.id });
  if (!row) return jsonError(500, "The picture could not be saved");
  try {
    await putImage(row.id, bytes);
  } catch {
    await db.delete(images).where(eq(images.id, row.id));
    return jsonError(500, "The picture could not be saved");
  }
  return Response.json({ id: row.id }, { status: 201 });
}
