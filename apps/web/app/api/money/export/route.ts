import { aliasedTable, and, desc, eq, inArray, or } from "drizzle-orm";
import { assetOf, ASSET_INFO, exportDirection, exportTimestamp, exportWorth, formatUnits, toCsv, worthInCurrency, type AssetId } from "@tsunagu/core";
import { paymentRequests, receipts, shopOrderDetails, shopOrders, users } from "@tsunagu/db";
import { purposeLabel } from "@/lib/purposes";
import { RATE_CURRENCIES, type RateCurrency, type Rates } from "@/lib/rates";
import { db, jsonError, requireUser } from "@/lib/server";
import { savedZoneOf } from "@/lib/time-zone";

/** What a row was for; a question is "answered" only once it was paid for (QA area F, finding 10). */
function what(purpose: string, status: string): string {
  if (purpose === "ask" && status !== "paid") return status === "held" ? "Question, not answered yet" : "Question, not answered";
  return purposeLabel(purpose);
}

const EXPORT_LIMIT = 50_000;

/** An amount as a plain decimal a spreadsheet reads as a number (no thousands separators). */
const plain = (units: bigint, asset: AssetId = "ckb"): string => formatUnits(units, asset).replace(/,/g, "");

/**
 * Every payment the signed-in person received or sent, as a CSV for their records or taxes: when,
 * which way, what for, with whom, the amounts and the asset they are in (CKB or RUSD), what it was worth at the time (from the rate stored
 * with the payment), the status and the public receipt. Only their own payments.
 */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const wanted = (new URL(request.url).searchParams.get("currency") ?? "usd").toLowerCase();
  if (!(RATE_CURRENCIES as readonly string[]).includes(wanted)) return jsonError(400, `currency must be one of ${RATE_CURRENCIES.join(", ")}`);
  const currency = wanted as RateCurrency;
  const payer = aliasedTable(users, "payer");
  const payee = aliasedTable(users, "payee");
  const rows = await db.select({
    at: paymentRequests.updatedAt, purpose: paymentRequests.purpose, status: paymentRequests.status,
    asset: paymentRequests.assetId, amount: paymentRequests.assetAmount, fee: paymentRequests.platformFee, quote: paymentRequests.quote,
    hash: paymentRequests.paymentHash, payeeUserId: paymentRequests.payeeUserId,
    payerHandle: payer.handle, payeeHandle: payee.handle, payerLabel: receipts.payerLabel, slug: receipts.publicSlug,
    choice: shopOrderDetails.variantLabel, code: shopOrderDetails.discountCode, off: shopOrderDetails.discountAmount,
  }).from(paymentRequests)
    .leftJoin(receipts, eq(receipts.paymentRequestId, paymentRequests.id))
    .leftJoin(payer, eq(payer.id, paymentRequests.payerUserId))
    .leftJoin(payee, eq(payee.id, paymentRequests.payeeUserId))
    // A shop order's choice and discount code (ADR-220, ADR-221), empty for everything else.
    .leftJoin(shopOrders, eq(shopOrders.paymentRequestId, paymentRequests.id))
    .leftJoin(shopOrderDetails, eq(shopOrderDetails.orderId, shopOrders.id))
    .where(and(or(eq(paymentRequests.payeeUserId, user.id), eq(paymentRequests.payerUserId, user.id)), inArray(paymentRequests.status, ["paid", "refunded", "held"])))
    .orderBy(desc(paymentRequests.updatedAt)).limit(EXPORT_LIMIT);

  // Receipt links name the public site, not the address the server sees behind a proxy.
  const origin = (process.env.RP_ORIGIN?.trim().replace(/\/+$/, "")) || new URL(request.url).origin;
  const code = currency.toUpperCase();
  // Dates as her own clock read them, in the zone she saved, as Money and Stats cut months (finding 4).
  const zone = await savedZoneOf(user.id);
  const csv = toCsv(
    // Amounts are in each row's own asset (the last column), so their headers name none.
    [`Date (${zone})`, "Direction", "What", "With", "Amount", "Tsunagu fee", "Net", `Worth when paid (${code})`, "Status", "Receipt", "Payment hash", "Asset", "Choice", "Discount code", "Discount"],
    rows.map((r) => {
      const received = r.payeeUserId === user.id;
      const gross = r.amount + r.fee;
      const asset = assetOf(r.asset);
      const worthNow = worthInCurrency(gross, asset, (r.quote as Rates | null)?.perCkb, currency, (r.quote as Rates | null)?.perBtc);
      const worth = worthNow === null ? "" : exportWorth(worthNow);
      const status = r.status === "paid" ? "paid" : r.status === "held" ? "held" : "refunded";
      return [
        exportTimestamp(r.at, zone), exportDirection(received, status), what(r.purpose, r.status),
        received ? (r.payerLabel ?? r.payerHandle ?? "Someone") : (r.payeeHandle ?? "Someone"),
        plain(gross, asset), plain(r.fee, asset), plain(received ? r.amount : gross, asset), worth,
        r.status === "paid" ? "Paid" : r.status === "held" ? "Held" : "Refunded", r.slug ? `${origin}/r/${r.slug}` : "", r.hash, ASSET_INFO[asset].symbol,
        r.choice ?? "", r.code ?? "", r.off !== null ? plain(r.off, asset) : "",
      ];
    }),
  );
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="tsunagu-${user.handle ?? "payments"}-${day}.csv"`,
      "cache-control": "no-store",
    },
  });
}
