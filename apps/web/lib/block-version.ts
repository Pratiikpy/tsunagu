import "server-only";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { blocks } from "@tsunagu/db";
import { db } from "./server";

/**
 * What an open block editor last saw of a block, so a save from a stale tab or device can't quietly
 * undo a newer one (QA area B, M02: tab B's save put back the title tab A had just changed).
 *
 * The version covers what an editor writes: the title, the asset and the settings. It leaves out
 * what is set elsewhere and never sent by an editor (uploaded chapters and files, which the save
 * merges in from what is stored), the page position (reordering doesn't touch a block's words) and
 * whether it is shown (each save states that explicitly, as the button pressed says).
 */
const SET_ELSEWHERE: ReadonlySet<string> = new Set(["chapters", "assetId", "kind", "fileName", "bytes"]);

/** JSON with object keys in a fixed order, so the same settings always give the same version. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function blockVersion(row: { title: string; config: unknown; currency: string | null }): string {
  const config = row.config && typeof row.config === "object" && !Array.isArray(row.config)
    ? Object.fromEntries(Object.entries(row.config as Record<string, unknown>).filter(([k]) => !SET_ELSEWHERE.has(k)))
    : row.config;
  return createHash("sha256").update(stable({ t: row.title, a: row.currency === "rusd" ? "rusd" : "ckb", c: config })).digest("base64url").slice(0, 22);
}

/** The version of one of a creator's blocks as stored now, or null when it isn't hers. */
export async function storedBlockVersion(userId: string, id: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select({ title: blocks.title, config: blocks.config, currency: blocks.currency }).from(blocks)
    .where(and(eq(blocks.id, id), eq(blocks.userId, userId)));
  return row ? blockVersion(row) : null;
}

/**
 * A block's prices in the creator's own currency, as stored, for routes that rewrite its settings
 * from a parsed copy (adding a chapter, uploading a file): the parsed copy has no `local`, and
 * writing it back used to switch the block to CKB without her knowing.
 */
export async function keptLocal(id: string): Promise<{ local?: unknown }> {
  const [row] = await db.select({ config: blocks.config }).from(blocks).where(eq(blocks.id, id));
  const local = (row?.config as { local?: unknown } | undefined)?.local;
  return local === undefined || local === null ? {} : { local };
}

/** The refusal a stale save gets. What was typed stays in the editor; nothing was written. */
export const BLOCK_CHANGED = "This block was changed in another tab or on another device after you opened it, so this didn't save. What you typed is still here: copy anything you need, reload to see the latest, then make your change again.";
