import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { DISCOUNT_CODE_PATTERN, LOCAL_CURRENCIES, parseCkb, parseLocal, validateDiscountCode, normalizeDiscountCode, DISCOUNT_MAX_CODES, type DiscountCode } from "@tsunagu/core";
import { blocks, discountCodes } from "@tsunagu/db";
import { codeUses } from "./shop-quote";
import { db } from "./server";

/** A code as its creator sees it, with how often it has been used. */
export interface DiscountCodeView {
  id: string; code: string; kind: "percent" | "fixed"; percent: number | null; amount: string | null; currency: string;
  maxUses: number | null; expiresAt: string | null; active: boolean; blockId: string | null; blockTitle: string | null; uses: number;
}

export async function listDiscountCodes(userId: string): Promise<DiscountCodeView[]> {
  const rows = await db.select({ d: discountCodes, title: blocks.title }).from(discountCodes)
    .leftJoin(blocks, eq(discountCodes.blockId, blocks.id))
    .where(eq(discountCodes.userId, userId)).orderBy(asc(discountCodes.createdAt));
  return Promise.all(rows.map(async ({ d, title }) => ({
    id: d.id, code: d.code, kind: d.kind as DiscountCodeView["kind"], percent: d.percent, amount: d.amount?.toString() ?? null, currency: d.currency,
    maxUses: d.maxUses, expiresAt: d.expiresAt?.toISOString() ?? null, active: d.active, blockId: d.blockId, blockTitle: title, uses: await codeUses(d.id),
  })));
}

/** A refusal in words, with the HTTP status to answer with. */
export class DiscountInputError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** What a creator sent to make a code, read and checked; throws DiscountInputError. */
export async function readNewCode(userId: string, body: Record<string, unknown> | null): Promise<Omit<DiscountCode, "active">> {
  if (!body) throw new DiscountInputError(400, "Malformed request");
  const code = typeof body.code === "string" ? normalizeDiscountCode(body.code) : "";
  // The code itself first: it is what she typed first, so its problem is the one to name.
  if (!DISCOUNT_CODE_PATTERN.test(code)) throw new DiscountInputError(400, "Use 3 to 20 letters, numbers or dashes, like SPRING10");
  const kind = body.kind === "percent" || body.kind === "fixed" ? body.kind : null;
  if (!kind) throw new DiscountInputError(400, "Choose a percentage or a fixed amount");
  const currency = typeof body.currency === "string" ? body.currency : "";
  if (currency !== "ckb" && currency !== "rusd" && !(currency in LOCAL_CURRENCIES)) throw new DiscountInputError(400, "That currency isn't supported");
  let amount: bigint | null = null;
  if (kind === "fixed") {
    const typed = typeof body.amount === "string" ? body.amount : "";
    try { amount = currency === "ckb" || currency === "rusd" ? parseCkb(typed) : parseLocal(typed, currency); }
    catch { throw new DiscountInputError(400, `Type the amount off as a number of ${currency.toUpperCase()}, like 5 or 2.5`); }
  }
  const percent = kind === "percent" ? (typeof body.percent === "number" ? body.percent : NaN) : null;
  const maxUses = body.maxUses === null || body.maxUses === undefined || body.maxUses === "" ? null : Number(body.maxUses);
  let expiresAt: Date | null = null;
  if (typeof body.expiresAt === "string" && body.expiresAt) {
    // A date alone ends at the close of that day, UTC.
    const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt) ? `${body.expiresAt}T23:59:59Z` : body.expiresAt);
    if (!Number.isFinite(t)) throw new DiscountInputError(400, "That end date can't be read");
    expiresAt = new Date(t);
  }
  let blockId: string | null = null;
  if (typeof body.blockId === "string" && body.blockId) {
    const [b] = await db.select({ id: blocks.id }).from(blocks)
      .where(and(eq(blocks.id, body.blockId), eq(blocks.userId, userId), eq(blocks.type, "shop_item"), ne(blocks.status, "archived")));
    if (!b) throw new DiscountInputError(400, "Choose one of your shop items, or all of them");
    blockId = b.id;
  }
  const d = { code, kind, percent, amount, currency, maxUses, expiresAt, blockId } as const;
  const check = validateDiscountCode(d, new Date());
  if (!check.ok) throw new DiscountInputError(400, check.reason);
  const [n] = await db.select({ n: sql<string>`count(*)` }).from(discountCodes).where(eq(discountCodes.userId, userId));
  if (Number(n?.n ?? 0) >= DISCOUNT_MAX_CODES) throw new DiscountInputError(409, `You have ${DISCOUNT_MAX_CODES} codes. Remove one you no longer use first.`);
  return d;
}
