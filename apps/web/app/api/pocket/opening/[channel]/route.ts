import { gateway, jsonError, requireUser } from "@/lib/server";

/**
 * Has the hub given up on opening this channel? Fiber records a failed opening (for example a
 * funding transaction it rejected) on the hub's side, which the tenant's own view does not show.
 * Read-only; reveals nothing but that channel's own failure.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ channel: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const { channel } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(channel)) return jsonError(400, "Malformed channel id");
  const res = (await gateway.pendingChannels().catch(() => null)) as { channels?: Array<{ channel_id: string; state?: { state_name?: string }; failure_detail?: string | null }> } | null;
  const c = res?.channels?.find((x) => x.channel_id === channel);
  const failed = Boolean(c && (c.failure_detail || /Closed|Abort|Abandon|Fail/i.test(c.state?.state_name ?? "")));
  return Response.json({ failed, detail: failed ? (c?.failure_detail ?? c?.state?.state_name ?? null) : null });
}
