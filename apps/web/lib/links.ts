import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import { linkConfigFromJson, type LinkConfig } from "@tsunagu/core";
import { blocks } from "@tsunagu/db";
import { db } from "./server";

/** A plain link block (ADR-222). */
export interface LinkBlockView { id: string; title: string; status: "draft" | "live" | "hidden"; config: LinkConfig; userId: string }

export async function listLinkBlocks(userId: string, opts: { liveOnly: boolean }): Promise<LinkBlockView[]> {
  const rows = await db.select().from(blocks)
    .where(and(eq(blocks.userId, userId), eq(blocks.type, "link"), opts.liveOnly ? eq(blocks.status, "live") : ne(blocks.status, "archived")))
    .orderBy(asc(blocks.position), asc(blocks.createdAt));
  return rows.flatMap((r) => {
    const config = linkConfigFromJson(r.config);
    return config && r.status !== "archived" ? [{ id: r.id, title: r.title, status: r.status, config, userId: r.userId }] : [];
  });
}
