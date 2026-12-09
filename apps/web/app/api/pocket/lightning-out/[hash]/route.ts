import { and, eq } from "drizzle-orm";
import { lightningPayouts } from "@tsunagu/db";
import { getCchOrder } from "@/lib/cch";
import { db, jsonError, requireUser } from "@/lib/server";

/** Where one of the creator's take-outs to Lightning is now, read fresh from the CCH. */
export async function GET(_request: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { hash } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(hash)) return jsonError(404, "No such take-out");
  const [row] = await db.select().from(lightningPayouts).where(and(eq(lightningPayouts.paymentHash, hash), eq(lightningPayouts.userId, user.id)));
  if (!row) return jsonError(404, "No such take-out");
  let status = row.cchStatus;
  if (status !== "Success" && status !== "Failed") {
    const order = await getCchOrder(hash).catch(() => null);
    if (order?.status && order.status !== status) {
      status = order.status;
      await db.update(lightningPayouts).set({ cchStatus: status, updatedAt: new Date() }).where(eq(lightningPayouts.id, row.id));
    }
  }
  return Response.json({ status, receiveSats: row.amountSats.toString(), bridgeFeeSats: row.feeSats.toString() }, { headers: { "cache-control": "no-store" } });
}

export const dynamic = "force-dynamic";
