import "server-only";
import { inArray } from "drizzle-orm";
import { blocks } from "@tsunagu/db";
import { orderLocalPrice, type OrderLocalPrice } from "./order-local";
import { db } from "./server";

/** Each order's or goal's own-money price by block id (ADR-223); blocks priced in their asset are left out. */
export async function orderLocalPrices(blockIds: readonly string[]): Promise<Map<string, OrderLocalPrice>> {
  const out = new Map<string, OrderLocalPrice>();
  if (blockIds.length === 0) return out;
  const rows = await db.select({ id: blocks.id, config: blocks.config }).from(blocks).where(inArray(blocks.id, [...blockIds]));
  for (const r of rows) {
    const local = orderLocalPrice(r.config);
    if (local) out.set(r.id, local);
  }
  return out;
}
