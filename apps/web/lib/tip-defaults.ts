import "server-only";
import { defaultTipConfig, localToShannons, tipConfigToJson, type LocalPricing } from "@tsunagu/core";
import { currentRates } from "./rates";
import { pocketSettings } from "./server";

/**
 * A new tip jar's amounts are set in money people know (ADR-173): $1, $3, $5 and $10, charged in CKB
 * at each payment's rate like any locally priced block (ADR-9). The old fixed 1/5/10/50 CKB came to
 * fractions of a cent. The creator changes them, or their currency, in the editor.
 *
 * On the test networks CKB is free and a test pocket holds about 400 CKB, which $1 at the real rate
 * would already exceed: there the jar keeps CKB amounts a test pocket can pay, and every amount still
 * shows its real-world worth beside it.
 */
export const DEFAULT_TIP_LOCAL: LocalPricing = { currency: "usd", fields: { amounts: ["100", "300", "500", "1000"] } };

/** The stored config of a new tip jar: dollar amounts when today's rate is known, else the CKB defaults. */
export async function defaultTipJar(): Promise<Record<string, unknown>> {
  const config = defaultTipConfig();
  if (pocketSettings.network !== "mainnet") return tipConfigToJson(config) as Record<string, unknown>;
  const rate = (await currentRates())?.perCkb.usd;
  // Without a rate a dollar price couldn't be charged; the jar starts in CKB and stays chargeable.
  if (!rate) return tipConfigToJson(config) as Record<string, unknown>;
  const minors = DEFAULT_TIP_LOCAL.fields.amounts as readonly string[];
  const amounts = minors.map((m) => localToShannons(BigInt(m), "usd", rate));
  return { ...(tipConfigToJson({ ...config, amounts }) as Record<string, unknown>), local: DEFAULT_TIP_LOCAL };
}
