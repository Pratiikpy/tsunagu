import { clientAddressFrom } from "@tsunagu/core";
import { jsonError } from "@/lib/server";
import { priced, RatesUnavailableError } from "@/lib/local-pricing";
import { shopBlock } from "@/lib/shop";
import { quoteShop, shopQuoteInput, ShopQuoteRefused } from "@/lib/shop-quote";

/**
 * What an order would cost now, with its choice, delivery and discount code (ADR-221), so the
 * checkout shows the code's effect before anything is paid. Reserves nothing; the checkout prices
 * the order again, under its locks, when it is made.
 */
export async function POST(request: Request, { params }: { params: Promise<{ blockId: string }> }) {
  const block = await shopBlock((await params).blockId);
  if (!block || block.status !== "live") return jsonError(404, "This isn't for sale right now");
  const input = { ...shopQuoteInput((await request.json().catch(() => null)) as Parameters<typeof shopQuoteInput>[0]), from: clientAddressFrom(request.headers.get("x-forwarded-for"), process.env.TRUST_PROXY_HEADERS) };
  try {
    const q = await quoteShop(block, await priced(block), input);
    return Response.json({
      listTotal: q.listTotal.toString(), total: q.total.toString(), items: q.line.items.toString(), deliveryFee: q.line.deliveryFee.toString(),
      discount: q.discount ? { code: q.discount.code, off: q.discount.off.toString(), percent: q.discount.percent } : null,
    }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof RatesUnavailableError) return jsonError(503, e.message);
    if (e instanceof ShopQuoteRefused) return jsonError(e.status, e.message);
    throw e;
  }
}
