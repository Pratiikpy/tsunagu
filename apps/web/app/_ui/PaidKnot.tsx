import { Bunny, Drop, Heart, Knot, Seal, Thread, Twinkle } from "../_landing/art/kit";

/**
 * The moment a payment lands (design language: a mizuhiki knot when paid): the red thread tied
 * between the fan's heart and the creator's bunny, with the Paid seal. Used where a success screen
 * was a pill and a line (visual audit P2 #9).
 */
export function PaidKnot({ label }: { label: string }) {
  return (
    <svg className="paid-knot" viewBox="0 0 320 132" role="img" aria-label={label}>
      <Thread d="M18 96C70 70 110 112 160 92S250 66 302 92" />
      <Knot x={160} y={92} s={1.15} />
      <Heart x={44} y={70} s={1.6} />
      <Drop x={14} y={18} s={0.42} bob={0.4} />
      <Bunny x={226} y={4} s={0.62} bob={0} />
      <Twinkle x={110} y={34} />
      <Twinkle x={206} y={26} delay={0.8} />
      <Seal x={110} y={58} r={24} en="Paid" ja="支払済" rot={-10} />
    </svg>
  );
}
