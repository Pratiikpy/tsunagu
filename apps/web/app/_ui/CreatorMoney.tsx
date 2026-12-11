import { formatLocalMinor, formatLocalMoney } from "@tsunagu/core";
import type { CreatorPrice } from "./creator-price";

/** An amount the creator set in her own money ("¥50,000"), as written; nothing for none. */
export function CreatorMoney({ price }: { price: CreatorPrice | null }) {
  if (!price) return null;
  return <>{formatLocalMoney(Number(formatLocalMinor(BigInt(price.minor), price.currency)), price.currency, "en-GB")}</>;
}
