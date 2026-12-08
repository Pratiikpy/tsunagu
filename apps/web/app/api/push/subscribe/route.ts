import { and, eq } from "drizzle-orm";
import { pushSubscriptions } from "@tsunagu/db";
import { allowedEndpoint, subscriptionKeysProblem } from "@tsunagu/notify";
import { vapid } from "@/lib/push";
import { db, jsonError, pocketSettings, requireUser } from "@/lib/server";

const KEY = /^[A-Za-z0-9_-]{16,200}$/;

/** The public VAPID key a browser subscribes with; null when this server has no push set up. */
export async function GET() {
  return Response.json({ publicKey: vapid()?.publicKey ?? null });
}

/** Turn notifications on in this browser: store its push subscription for the signed-in person. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = body?.endpoint, p256dh = body?.keys?.p256dh, auth = body?.keys?.auth;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string" || !KEY.test(p256dh) || !KEY.test(auth)) return jsonError(400, "That isn't a push subscription");
  if (!allowedEndpoint(endpoint, pocketSettings.devChain)) return jsonError(400, "That push service isn't supported");
  // Keys that can't encrypt a message would fail every send until retired (QA area F, E3): refuse them now.
  if (subscriptionKeysProblem({ p256dh, auth })) return jsonError(400, "That isn't a push subscription");
  // An endpoint already stored moves to whoever posts it only with the same keys: the browser that
  // holds the subscription (someone signing in on a shared device) has them; someone who merely
  // learned the endpoint URL does not, and must not divert another person's alerts (QA area G).
  const [stored] = await db.insert(pushSubscriptions).values({ userId: user.id, endpoint, p256dh, auth })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: user.id, p256dh, auth, failures: 0, updatedAt: new Date() },
      setWhere: and(eq(pushSubscriptions.p256dh, p256dh), eq(pushSubscriptions.auth, auth)) })
    .returning({ userId: pushSubscriptions.userId });
  if (!stored) return jsonError(409, "This browser's notifications belong to another account. Turn them off there first, or turn notifications off and on again in this browser.");
  return Response.json({ ok: true }, { status: 201 });
}

/** Turn them off in this browser. */
export async function DELETE(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return jsonError(400, "Missing endpoint");
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, body.endpoint), eq(pushSubscriptions.userId, user.id)));
  return Response.json({ ok: true });
}
