import { eq } from "drizzle-orm";
import { pushSubscriptions } from "@tsunagu/db";
import { pushTo } from "@/lib/push";
import { db, jsonError, requireUser } from "@/lib/server";

/** Send yourself a test notification, to check they arrive on this device. */
export async function POST() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const sent = await pushTo(user.id, { title: "Notifications are on", body: "Tsunagu will tell you when money waits for you.", url: "/home", tag: "test" });
  if (sent === 0) {
    // Say which it is: no browser set up, or a browser set up that the push service refused.
    const [any] = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id)).limit(1);
    return jsonError(409, any
      ? "Your browser is set up, but its notification service didn't take the test just now. Try again in a minute."
      : "No browser is set up for notifications yet");
  }
  return Response.json({ sent });
}
