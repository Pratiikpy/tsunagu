import { eq } from "drizzle-orm";
import { AVATARS, NOTIFY_GROUPS, THEMES, validTimeZone } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";
import { rememberTimeZone } from "@/lib/time-zone";

const NAME_MAX = 40;
const BIO_MAX = 160;

/** Update the signed-in person's look, picture, display name, bio, notification settings or time zone. */
export async function PATCH(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { theme?: unknown; avatar?: unknown; displayName?: unknown; bio?: unknown; notifyPrefs?: unknown; timeZone?: unknown } | null;
  if (!body) return jsonError(400, "Malformed request");
  const patch: Partial<typeof users.$inferInsert> = {};
  if (body.theme !== undefined) {
    if (typeof body.theme !== "string" || !(THEMES as readonly string[]).includes(body.theme)) return jsonError(400, "Unknown look");
    patch.theme = body.theme;
  }
  if (body.avatar !== undefined) {
    if (typeof body.avatar !== "string" || !(AVATARS as readonly string[]).includes(body.avatar)) return jsonError(400, "Pick one of the characters");
    patch.avatar = body.avatar;
  }
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== "string" || body.displayName.trim().length > NAME_MAX) return jsonError(400, `Keep your name under ${NAME_MAX + 1} characters`);
    patch.displayName = body.displayName.trim();
  }
  if (body.bio !== undefined) {
    if (typeof body.bio !== "string" || body.bio.length > BIO_MAX) return jsonError(400, `Keep your bio under ${BIO_MAX + 1} characters`);
    patch.bio = body.bio.trim();
  }
  if (body.notifyPrefs !== undefined) {
    const p = body.notifyPrefs as { off?: unknown; quietHours?: unknown; timeZone?: unknown } | null;
    const groups = NOTIFY_GROUPS as readonly string[];
    if (!p || !Array.isArray(p.off) || !p.off.every((g) => typeof g === "string" && groups.includes(g)) || typeof p.quietHours !== "boolean"
      || typeof p.timeZone !== "string" || !validTimeZone(p.timeZone)) return jsonError(400, "Those notification settings aren't valid");
    patch.notifyPrefs = { off: [...new Set(p.off as string[])], quietHours: p.quietHours, timeZone: p.timeZone };
  }
  // The time zone alone (Settings → Notifications saves this browser's when none was saved yet).
  if (body.timeZone !== undefined && patch.notifyPrefs === undefined) {
    if (typeof body.timeZone !== "string" || !validTimeZone(body.timeZone)) return jsonError(400, "That time zone isn't valid");
    await rememberTimeZone(user.id, body.timeZone, "set");
    if (Object.keys(patch).length === 0) return Response.json({ ok: true });
  }
  if (Object.keys(patch).length === 0) return jsonError(400, "Nothing to change");
  await db.update(users).set(patch).where(eq(users.id, user.id));
  return Response.json({ ok: true });
}
