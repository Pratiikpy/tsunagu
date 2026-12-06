import { eq } from "drizzle-orm";
import { images } from "@tsunagu/db";
import { getImage } from "@/lib/media-store";
import { db } from "@/lib/server";

/** A page picture. Public and never changes (a new picture gets a new id), so it caches for a year. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await db.select({ mime: images.mime }).from(images).where(eq(images.id, id));
  if (!row) return new Response("Not found", { status: 404 });
  const bytes = await getImage(id).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(bytes.slice().buffer, {
    headers: {
      "content-type": row.mime, "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
    },
  });
}
