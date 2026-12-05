import { campaignView } from "@/lib/campaigns";
import { payments } from "@/lib/server";
import { jsonError } from "@/lib/server";

/** A group order's public state and the terms a fan's pledge is built from. Read through the hub. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, "No such order");
  await payments.reconcileCampaign(id).catch(() => null);
  const view = await campaignView(id);
  return view ? Response.json(view) : jsonError(404, "No such order");
}
