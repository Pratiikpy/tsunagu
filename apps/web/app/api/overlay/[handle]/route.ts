import { findCreator, wallSince } from "@/app/[handle]/data";
import { jsonError } from "@/lib/server";

/**
 * New public notes for a creator's stream overlay: treats that became paid after `after`. Only what
 * the thank-you wall already shows publicly. Without `after`, it returns the server's time, so the
 * overlay alerts only for what arrives once it is open.
 */
export async function GET(request: Request, { params }: { params: Promise<{ handle: string }> }) {
  const creator = await findCreator((await params).handle);
  if (!creator) return jsonError(404, "No one has this link");
  const raw = new URL(request.url).searchParams.get("after");
  const now = new Date();
  if (!raw) return Response.json({ now: now.toISOString(), notes: [] }, { headers: { "cache-control": "no-store" } });
  const after = new Date(raw);
  if (Number.isNaN(after.getTime())) return jsonError(400, "after must be a date");
  const notes = await wallSince(creator.id, after);
  return Response.json({
    now: now.toISOString(),
    notes: notes.map((n) => ({ id: n.id, from: n.from, body: n.body, paid: n.paid.toString(), asset: n.asset, at: n.at.toISOString() })),
  }, { headers: { "cache-control": "no-store" } });
}
