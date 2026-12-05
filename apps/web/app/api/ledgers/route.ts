import { randomBytes } from "node:crypto";
import { ledgerMembers, ledgers } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** Start a shared tab; its creator is its first member and gets an invite link to share. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { title?: unknown } | null;
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 60) return jsonError(400, "Name the tab in up to 60 characters");
  const created = await db.transaction(async (tx) => {
    const [l] = await tx.insert(ledgers).values({ ownerUserId: user.id, title, inviteSlug: randomBytes(12).toString("base64url") }).returning({ id: ledgers.id });
    if (!l) throw new Error("ledger insert returned nothing");
    await tx.insert(ledgerMembers).values({ ledgerId: l.id, userId: user.id });
    return l;
  });
  return Response.json(created, { status: 201 });
}
