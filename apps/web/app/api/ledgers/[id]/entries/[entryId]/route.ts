import { and, eq, sql } from "drizzle-orm";
import { expenseChangeRefusal } from "@tsunagu/core";
import { ledgerEntries } from "@tsunagu/db";
import { isMember, ledgerView, readExpense } from "@/lib/ledgers";
import { db, jsonError, requireUser } from "@/lib/server";

type Params = { params: Promise<{ id: string; entryId: string }> };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A refusal decided under the tab's lock: nothing changed. */
class ChangeRefused extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

/**
 * Correct or remove an expense (QA area E, finding 5). Only the person who added it may, and only
 * while it is unpaid (expenseChangeRefusal). The check and the change run under the tab's settle-up
 * lock, so a payment can't be worked out from the old figures at the same moment the expense changes.
 * Every member's next look shows the recomputed tab.
 */
async function change(request: Request, { params }: Params, apply: (tx: Tx, ledgerId: string, entryId: string, body: unknown) => Promise<string | null>): Promise<Response> {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { id: ledgerId, entryId } = await params;
  if (!(await isMember(ledgerId, user.id)) || !/^[0-9a-f-]{36}$/.test(entryId)) return jsonError(404, "No such expense");
  const body = await request.json().catch(() => null);
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ledger-settle:${ledgerId}`}))`);
      const [entry] = await tx.select().from(ledgerEntries).where(and(eq(ledgerEntries.id, entryId), eq(ledgerEntries.ledgerId, ledgerId)));
      if (!entry) throw new ChangeRefused("No such expense", 404);
      const view = await ledgerView(ledgerId);
      const refusal = expenseChangeRefusal({ createdBy: entry.createdByUserId, createdAt: entry.createdAt },
        user.id, (view?.settlements ?? []).map((s) => ({ at: new Date(s.at), status: s.status })));
      if (refusal) throw new ChangeRefused(refusal, 409);
      const bad = await apply(tx, ledgerId, entryId, body);
      if (bad) throw new ChangeRefused(bad, 400);
    });
  } catch (e) {
    if (e instanceof ChangeRefused) return jsonError(e.status, e.message);
    throw e;
  }
  return Response.json({ ok: true });
}

export async function PATCH(request: Request, ctx: Params) {
  return change(request, ctx, async (tx, ledgerId, entryId, body) => {
    const expense = await readExpense(ledgerId, body as Parameters<typeof readExpense>[1]);
    if (typeof expense === "string") return expense;
    await tx.update(ledgerEntries).set({ description: expense.description, amount: expense.amount, paidByUserId: expense.paidBy, sharedBy: expense.sharedBy, shares: expense.shares, updatedAt: new Date() })
      .where(eq(ledgerEntries.id, entryId));
    return null;
  });
}

export async function DELETE(request: Request, ctx: Params) {
  return change(request, ctx, async (tx, _ledgerId, entryId) => {
    await tx.delete(ledgerEntries).where(eq(ledgerEntries.id, entryId));
    return null;
  });
}
