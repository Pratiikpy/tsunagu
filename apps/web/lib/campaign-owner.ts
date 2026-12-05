import "server-only";
import { eq } from "drizzle-orm";
import { blocks, campaigns } from "@tsunagu/db";
import { db } from "./server";

/** The campaign if the signed-in user owns it, else null. */
export async function ownedCampaign(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select({ c: campaigns, ownerId: blocks.userId }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id)).where(eq(campaigns.id, id));
  return row && row.ownerId === userId ? row.c : null;
}
