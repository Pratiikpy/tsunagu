import { formatAmount, platformFee, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { ICONS as JOIN } from "../_boards/V3Join";
import { LocalPrice } from "./LocalPrice";
import { Svg } from "./Svg";

type Props = {
  /** Who is paid, as the page names them. */
  payee: string;
  /** Everything that leaves the pocket, in the asset's base units. */
  amount: bigint;
  asset: AssetId;
  feeBasisPoints: number;
  /** Set aside until something happens (a join, a question, a booking): the payee gets it only then. */
  held?: boolean;
  /** What is bought, when it isn't just the total ("2 × Sticker sheet"). */
  item?: string;
  /** Signed in with a pocket: say where it is paid from, with a way to add money. */
  payingFrom?: boolean;
  testId?: string;
};

/**
 * What every pay sheet shows just above its button (fan audit C-10): the payee's share, Tsunagu's
 * fee, and what leaves the pocket, in the same dashed card on every block, so a fan always knows
 * exactly what is about to happen to their money before they tap.
 */
export function PayFooter({ payee, amount, asset, feeBasisPoints, held = false, item, payingFrom = false, testId = "pay-footer" }: Props) {
  const fmt = (v: bigint) => formatAmount(v, asset);
  const { fee, payeeAmount } = amount > 0n ? platformFee(amount, feeBasisPoints) : { fee: 0n, payeeAmount: 0n };
  return (
    <>
      <div className="breakdown pay-footer" data-testid={testId}>
        {item && <div><span>{item}</span><strong>{fmt(amount)}</strong></div>}
        <div><span>{held ? `${payee} gets, once it happens` : `${payee} gets`}</span><strong>{fmt(payeeAmount)}</strong></div>
        <div><span>Tsunagu fee ({feeBasisPoints / 100}%)</span><strong>{fmt(fee)}</strong></div>
        <hr />
        <div><strong>{held ? "You hold now" : "You pay"}</strong><span className="display" style={{ fontSize: 15 }}>{fmt(amount)}<LocalPrice shannons={amount} asset={asset} /></span></div>
      </div>
      {payingFrom && <PayingFrom asset={asset} />}
    </>
  );
}

/** Where the money comes from, with the one way to add more in that asset. */
export function PayingFrom({ asset }: { asset: AssetId }) {
  const ckb = asset === "ckb";
  return (
    <div className="paying-from" data-testid="paying-from">
      <Svg svg={JOIN[8]} /><span>Paying from <strong>your Tsunagu pocket</strong></span>
      <Link href={ckb ? "/pocket/add" : "/pocket"}>{ckb ? "Add money" : `Add ${asset.toUpperCase()}`}</Link>
    </div>
  );
}
