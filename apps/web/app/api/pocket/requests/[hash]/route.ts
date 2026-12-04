import { and, eq } from "drizzle-orm";
import { paymentRequests } from "@tsunagu/db";
import { db, jsonError, requireUser } from "@/lib/server";

/** The payee's pocket checks an arriving payment against the request we recorded. */
export async function GET(_request: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { hash } = await params;
  const [req] = await db.select({ amount: paymentRequests.assetAmount }).from(paymentRequests)
    .where(and(eq(paymentRequests.paymentHash, hash), eq(paymentRequests.payeeUserId, user.id)));
  return req ? Response.json({ amount: `0x${req.amount.toString(16)}` }) : jsonError(404, "No such request");
}
