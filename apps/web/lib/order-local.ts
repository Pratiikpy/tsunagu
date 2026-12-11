import { localPricingFromJson, type LocalPricing } from "@tsunagu/core";

/**
 * A group order's or goal's price as the creator set it in her own money (ADR-223). Held money needs
 * a fixed amount when the order opens, so the order is charged in its asset at the rate of that
 * moment; her own price is kept beside it, with when it was set, so the order card, the join screen
 * and the receipt can show her price first and name the fixed amount truthfully.
 */
export interface OrderLocalPrice {
  readonly currency: string;
  /** Minor units (cents, whole yen) per field: `unitPrice` for an order; `targetAmount` and `minShare` for a goal. */
  readonly fields: Readonly<Record<string, string>>;
  /** When the asset amount was fixed from it. */
  readonly setAt: string;
}

const FIELDS = { order: ["unitPrice"], goal: ["targetAmount", "minShare"] } as const;

/** What the creator sent when publishing, checked: only this kind's fields, all present, one amount each. */
export function readOrderLocal(raw: unknown, kind: "order" | "goal"): LocalPricing | null | "invalid" {
  if (raw === undefined || raw === null) return null;
  const local = localPricingFromJson(raw);
  if (!local) return "invalid";
  const want: readonly string[] = FIELDS[kind];
  const keys = Object.keys(local.fields);
  if (keys.length !== want.length || !want.every((k) => typeof local.fields[k] === "string")) return "invalid";
  return local;
}

/** The order's own-money price from its block's stored config, or null when it was set in its asset. */
export function orderLocalPrice(rawConfig: unknown): OrderLocalPrice | null {
  const c = rawConfig as { local?: unknown; localSetAt?: unknown } | null;
  const local = localPricingFromJson(c?.local);
  if (!local || typeof c?.localSetAt !== "string") return null;
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(local.fields)) if (typeof v === "string") fields[k] = v;
  return { currency: local.currency, fields, setAt: c.localSetAt };
}

/** Her own-money amount for one field, shaped for PriceTag and receipts, or null. */
export function orderCreatorPrice(local: OrderLocalPrice | null, field: string): { currency: string; minor: string } | null {
  const minor = local?.fields[field];
  return local && minor ? { currency: local.currency, minor } : null;
}
