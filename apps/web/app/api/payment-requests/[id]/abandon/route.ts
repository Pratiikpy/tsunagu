import { HubError } from "@tsunagu/gateway";
import { jsonError, log, payments, requireUser } from "@/lib/server";

/**
 * The payer's pocket could not pay this request (the hub read it as failed, or it never started):
 * give it up now, so what it holds is free at once, for example the shop unit it reserved (QA area
 * C, finding 3). Only the payer may, and anything on its way, held or paid is never touched
 * (payments.abandonUnpaid reads the hub first and cancels the payee's invoice before letting go).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such payment");
  try {
    const status = await payments.abandonUnpaid(id, user.id);
    if (status === "not_yours") return jsonError(404, "No such payment");
    return Response.json({ status });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("request_abandon_hub_error", { error: e.message });
      return jsonError(502, "The network didn't answer. Nothing was taken; this is given up by itself in a few minutes.");
    }
    throw e;
  }
}
