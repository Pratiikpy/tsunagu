import { formatAmount, toCsv, assetOf } from "@tsunagu/core";
import { ownedCampaign } from "@/lib/campaign-owner";
import { joinersWithDetails } from "@/lib/join-details";
import { jsonError, requireUser } from "@/lib/server";

const STATE: Record<string, string> = { joining: "On its way", held: "Held", paid: "Charged", refunded: "Money back", failed: "Didn't go through" };

/**
 * The organizer's joiners as a spreadsheet (ADR-172): who, how many, their choice, their answer to
 * her question, what they hold or paid, and where delivery stands. The organizer's own order only;
 * formulas in what joiners wrote are defused (csvCell).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const c = await ownedCampaign(user.id, (await params).id);
  if (!c) return jsonError(404, "No such order");
  const rows = await joinersWithDetails(c.id);
  const csv = toCsv(
    ["Joined", "Name", "Handle", "How many", "Choice", "Answer", "Amount", "State", "Sent", "Sent note", "Received", "Let go"],
    rows.map((r) => [r.joinedAt, r.name, r.handle, r.quantity, r.option, r.contact, r.amount && r.assetId ? formatAmount(BigInt(r.amount), assetOf(r.assetId)) : null,
      r.releasedAt ? "Let go by you" : STATE[r.status] ?? r.status, r.shippedAt, r.shipNote, r.receivedAt, r.releasedAt]),
  );
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="joiners-${c.id.slice(0, 8)}.csv"`, "cache-control": "private, no-store" },
  });
}

export const dynamic = "force-dynamic";
