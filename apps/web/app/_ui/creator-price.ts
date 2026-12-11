/** A price the creator set in her own money: its currency and amount in minor units (ADR-9). */
export type CreatorPrice = { currency: string; minor: string };

/*
 * Plain (not a client module), so server pages can call it while rendering PriceTag.
 */
/** A view's creator-set price for one field ("price", or the first of "amounts"), or null. */
export function creatorPriceOf(local: { currency: string; fields: Readonly<Record<string, string | readonly string[]>> } | null | undefined, field: string): CreatorPrice | null {
  const v = local?.fields[field];
  const minor = typeof v === "string" ? v : Array.isArray(v) ? (v[0] as string | undefined) : undefined;
  return local && minor ? { currency: local.currency, minor } : null;
}
