import { requestFeedback } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The asker says whether a delivered request was helpful (ADR-226). Only the asker, only once it is
 * delivered and paid; they may change their mind. The creator's request page shows the tally.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.askerId !== user.id) return jsonError(404, "No such request");
  if (view.state !== "answered") return jsonError(409, "You can say how it went once it is delivered");
  const body = (await request.json().catch(() => null)) as { helpful?: unknown } | null;
  if (typeof body?.helpful !== "boolean") return jsonError(400, "Say whether it was helpful");
  await db.insert(requestFeedback).values({ askId: view.id, helpful: body.helpful })
    .onConflictDoUpdate({ target: requestFeedback.askId, set: { helpful: body.helpful, updatedAt: new Date() } });
  return Response.json({ helpful: body.helpful });
}
