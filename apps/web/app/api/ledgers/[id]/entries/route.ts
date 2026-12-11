import { ledgerEntries } from "@tsunagu/db";
import { isMember, readExpense } from "@/lib/ledgers";
import { db, jsonError, requireUser } from "@/lib/server";

/** Record who paid for something and who shares it. Any member can add an expense. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const ledgerId = (await params).id;
  if (!(await isMember(ledgerId, user.id))) return jsonError(404, "No such tab");
  const expense = await readExpense(ledgerId, (await request.json().catch(() => null)) as Parameters<typeof readExpense>[1]);
  if (typeof expense === "string") return jsonError(400, expense);
  const [e] = await db.insert(ledgerEntries).values({ ledgerId, paidByUserId: expense.paidBy, createdByUserId: user.id, description: expense.description, amount: expense.amount, sharedBy: expense.sharedBy, shares: expense.shares })
    .returning({ id: ledgerEntries.id });
  return Response.json(e, { status: 201 });
}
