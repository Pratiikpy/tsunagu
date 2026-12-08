import "server-only";
import { eq } from "drizzle-orm";
import { invoiceNumber, meteredConfigFromJson } from "@tsunagu/core";
import { blocks, chapterPurchases, invoices, mediaAssets, shopOrders } from "@tsunagu/db";
import { purposeLabel } from "./purposes";
import { db } from "./server";

/**
 * What a payment bought, named the way the buyer knows it: the item and how many, the unlock, the
 * chapter of which story, the club, the bill (QA area C, finding 6: receipts said only "Shop order",
 * "Unlock" or "Chapter"). Falls back to the kind of payment when the thing is gone.
 */
export async function itemBought(req: { id: string; purpose: string; blockId: string | null }): Promise<string> {
  const kind = purposeLabel(req.purpose);
  const [block] = req.blockId ? await db.select({ title: blocks.title, config: blocks.config }).from(blocks).where(eq(blocks.id, req.blockId)) : [];
  const title = block?.title.trim() || null;
  switch (req.purpose) {
    case "shop_item": {
      const [o] = await db.select({ quantity: shopOrders.quantity }).from(shopOrders).where(eq(shopOrders.paymentRequestId, req.id));
      return title ? `${title} × ${o?.quantity ?? 1}` : kind;
    }
    case "unlock": {
      const [file] = req.blockId ? await db.select({ name: mediaAssets.fileName }).from(mediaAssets).where(eq(mediaAssets.blockId, req.blockId)).limit(1) : [];
      const name = title && file?.name && file.name !== title ? `${title} (${file.name})` : title ?? file?.name ?? null;
      return name ? `Unlock: ${name}` : kind;
    }
    case "metered": {
      // Chapters are numbered as the story lists them, and named by their own title.
      const [c] = await db.select({ assetId: chapterPurchases.mediaAssetId }).from(chapterPurchases).where(eq(chapterPurchases.paymentRequestId, req.id));
      const chapters = meteredConfigFromJson(block?.config)?.chapters ?? [];
      const at = c ? chapters.findIndex((ch) => ch.assetId === c.assetId) : -1;
      const found = at >= 0 ? chapters[at] : undefined;
      const chapter = found ? `Chapter ${at + 1}, ${found.title}` : kind;
      return title ? `${chapter} (${title})` : chapter;
    }
    case "membership":
      return title ? `${title}: one month` : kind;
    case "invoice": {
      const [bill] = await db.select({ title: invoices.title, number: invoices.number }).from(invoices).where(eq(invoices.paymentRequestId, req.id));
      return bill ? `${bill.title.trim() || "Invoice"} (${invoiceNumber(bill.number)})` : kind;
    }
    default:
      return kind;
  }
}
