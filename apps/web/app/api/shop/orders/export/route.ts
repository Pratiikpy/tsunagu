import { ASSET_INFO, exportTimestamp, formatUnits, toCsv, type AssetId } from "@tsunagu/core";
import { ordersToSend } from "@/lib/shop";
import { requireUser } from "@/lib/server";
import { savedZoneOf } from "@/lib/time-zone";

const plain = (v: string | null, asset: AssetId) => (v === null ? "" : formatUnits(BigInt(v), asset).replace(/,/g, ""));

/**
 * The seller's shop orders as a spreadsheet: who bought what, which choice, how it is delivered,
 * the discount code and what it took off (ADR-220, ADR-221), what was paid, and where delivery
 * stands. Her own orders only; what buyers wrote is defused against formulas (toCsv).
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const orders = await ordersToSend(user.id);
  const zone = await savedZoneOf(user.id);
  const at = (iso: string | null) => (iso ? exportTimestamp(new Date(iso), zone) : "");
  const csv = toCsv(
    [`Paid (${zone})`, "Buyer", "Item", "Choice", "How many", "Delivery", "Note", "Before discount", "Discount code", "Discount", "Paid", "Asset", "State", "Sent", "Sent note", "Received"],
    orders.map((o) => [
      at(o.paidAt), o.buyerName, o.title, o.variantLabel ?? "", o.quantity, o.delivery?.label ?? "", o.note ?? "",
      plain(o.discount?.listTotal ?? null, o.assetId), o.discount?.code ?? "", plain(o.discount?.off ?? null, o.assetId),
      plain(o.total, o.assetId), ASSET_INFO[o.assetId].symbol,
      o.paid === "refunded" ? "Refunded" : o.status === "new" ? "To send" : o.status === "sent" ? "Sent" : "Received", at(o.sentAt), o.sentNote ?? "", at(o.receivedAt),
    ]),
  );
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="shop-orders-${day}.csv"`, "cache-control": "private, no-store" },
  });
}

export const dynamic = "force-dynamic";
