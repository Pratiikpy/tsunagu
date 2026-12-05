import { eq } from "drizzle-orm";
import { mediaAssets } from "@tsunagu/db";
import { getCiphertext } from "@/lib/media-store";
import { db, jsonError, requireUser } from "@/lib/server";
import { paidUnlock } from "@/lib/unlocks";

/** The encrypted file, for its creator or someone who paid for it. It is ciphertext either way. */
export async function GET(_request: Request, { params }: { params: Promise<{ assetId: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const id = (await params).assetId;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such file");
  const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
  if (!asset?.blockId) return jsonError(404, "No such file");
  if (asset.userId !== user.id && !(await paidUnlock(user.id, asset.blockId))) return jsonError(403, "Unlock this first");
  const bytes = await getCiphertext(asset.storageKey);
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store", "content-length": String(bytes.length) } });
}
