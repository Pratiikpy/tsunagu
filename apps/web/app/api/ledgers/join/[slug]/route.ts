import { count, eq } from "drizzle-orm";
import { LEDGER_MAX_MEMBERS } from "@tsunagu/core";
import { ledgerMembers, ledgers } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** Join a tab from its invite link. */
export async function POST(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const slug = (await params).slug;
  if (!/^[A-Za-z0-9_-]{16}$/.test(slug)) return jsonError(404, "No such tab");
  const [l] = await db.select({ id: ledgers.id }).from(ledgers).where(eq(ledgers.inviteSlug, slug));
  if (!l) return jsonError(404, "No such tab");
  const [n] = await db.select({ n: count() }).from(ledgerMembers).where(eq(ledgerMembers.ledgerId, l.id));
  if ((n?.n ?? 0) >= LEDGER_MAX_MEMBERS) return jsonError(409, `A tab has at most ${LEDGER_MAX_MEMBERS} people`);
  await db.insert(ledgerMembers).values({ ledgerId: l.id, userId: user.id }).onConflictDoNothing();
  return Response.json({ id: l.id });
}
