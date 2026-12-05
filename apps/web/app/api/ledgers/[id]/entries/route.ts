import { eq } from "drizzle-orm";
import { parseCkb, TIP_MAX } from "@tsunagu/core";
import { ledgerEntries, ledgerMembers } from "@tsunagu/db";
import { isMember } from "@/lib/ledgers";
import { db, jsonError, requireUser } from "@/lib/server";

/** Record who paid for something and who shares it. Any member can add an expense. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const ledgerId = (await params).id;
  if (!(await isMember(ledgerId, user.id))) return jsonError(404, "No such tab");
  const body = (await request.json().catch(() => null)) as { description?: unknown; amount?: unknown; paidBy?: unknown; sharedBy?: unknown } | null;
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  if (!description || description.length > 80) return jsonError(400, "What was it for? Up to 80 characters");
  let amount: bigint;
  try { amount = parseCkb(String(body?.amount ?? "")); } catch { return jsonError(400, "The amount is a number of CKB, like 12 or 2.5"); }
  if (amount <= 0n || amount > TIP_MAX * 10n) return jsonError(400, "Between 0.00000001 and 1,000,000 CKB");
  const members = new Set((await db.select({ id: ledgerMembers.userId }).from(ledgerMembers).where(eq(ledgerMembers.ledgerId, ledgerId))).map((m) => m.id));
  const paidBy = typeof body?.paidBy === "string" ? body.paidBy : "";
  const sharedBy = Array.isArray(body?.sharedBy) ? [...new Set((body.sharedBy as unknown[]).filter((s): s is string => typeof s === "string"))] : [];
  if (!members.has(paidBy)) return jsonError(400, "Who paid must be in the tab");
  if (sharedBy.length === 0 || sharedBy.some((s) => !members.has(s))) return jsonError(400, "Pick who shares it, from the tab");
  const [e] = await db.insert(ledgerEntries).values({ ledgerId, paidByUserId: paidBy, createdByUserId: user.id, description, amount, sharedBy }).returning({ id: ledgerEntries.id });
  return Response.json(e, { status: 201 });
}
