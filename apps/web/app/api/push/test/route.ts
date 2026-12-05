import { pushTo } from "@/lib/push";
import { jsonError, requireUser } from "@/lib/server";

/** Send yourself a test notification, to check they arrive on this device. */
export async function POST() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const sent = await pushTo(user.id, { title: "Notifications are on", body: "Tsunagu will tell you when money waits for you.", url: "/home", tag: "test" });
  if (sent === 0) return jsonError(409, "No browser is set up for notifications yet");
  return Response.json({ sent });
}
