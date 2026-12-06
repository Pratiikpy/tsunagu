import { and, eq } from "drizzle-orm";
import { paymentRequests } from "@tsunagu/db";
import { assetOf } from "@tsunagu/core";
import { udtScriptFor } from "@/lib/charge";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The payee's pocket checks an arriving payment against the request we recorded: the amount,
 * whether it is an instant sale or a group-order hold, the hash algorithm, and for a hold how long
 * it may last, and the asset it is in (the token's type script; none for CKB). The pocket accepts
 * nothing that does not match.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { hash } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(hash)) return jsonError(404, "No such request");
  const [req] = await db.select({ amount: paymentRequests.assetAmount, kind: paymentRequests.kind, hashAlgorithm: paymentRequests.hashAlgorithm, holdDeadlineAt: paymentRequests.holdDeadlineAt, assetId: paymentRequests.assetId })
    .from(paymentRequests).where(and(eq(paymentRequests.paymentHash, hash), eq(paymentRequests.payeeUserId, user.id)));
  if (!req) return jsonError(404, "No such request");
  return Response.json({
    amount: `0x${req.amount.toString(16)}`, kind: req.kind, hashAlgorithm: req.hashAlgorithm, udtTypeScript: udtScriptFor(assetOf(req.assetId)),
    ...(req.kind === "hold" && req.holdDeadlineAt ? { deadlineMs: req.holdDeadlineAt.getTime() } : {}),
  });
}
