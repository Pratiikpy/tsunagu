import { discountCodes } from "@tsunagu/db";
import { DiscountInputError, listDiscountCodes, readNewCode } from "@/lib/discounts";
import { db, jsonError, requireUser } from "@/lib/server";

/** The creator's discount codes, with their uses (ADR-221). */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  return Response.json({ codes: await listDiscountCodes(user.id) }, { headers: { "cache-control": "no-store" } });
}

/** Make a discount code for her shop items. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  try {
    const d = await readNewCode(user.id, (await request.json().catch(() => null)) as Record<string, unknown> | null);
    const [row] = await db.insert(discountCodes).values({ userId: user.id, ...d }).onConflictDoNothing().returning({ id: discountCodes.id });
    if (!row) return jsonError(409, `You already have a code called ${d.code}`);
    return Response.json({ id: row.id }, { status: 201 });
  } catch (e) {
    if (e instanceof DiscountInputError) return jsonError(e.status, e.message);
    throw e;
  }
}
