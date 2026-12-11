import { findCreator, wallSince } from "@/app/[handle]/data";
import { jsonError } from "@/lib/server";

/** How far back the overlay may ask: an hour. */
const OVERLAY_WINDOW_MS = 60 * 60_000;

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
  const asked = new Date(raw);
  if (Number.isNaN(asked.getTime())) return jsonError(400, "after must be a date");
  // An overlay alerts for what is new: it never needs more than the last hour, so this route can't
  // be paged back through a creator's whole history of amounts and names (audit 06, L13).
  const after = new Date(Math.max(asked.getTime(), now.getTime() - OVERLAY_WINDOW_MS));
  const notes = await wallSince(creator.id, after);
  return Response.json({
    now: now.toISOString(),
    notes: notes.map((n) => ({ id: n.id, from: n.from, body: n.body, paid: n.paid.toString(), asset: n.asset, at: n.at.toISOString() })),
  }, { headers: { "cache-control": "no-store" } });
}
