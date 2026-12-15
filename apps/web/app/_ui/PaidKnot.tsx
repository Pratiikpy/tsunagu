"use client";

import { useEffect } from "react";
import { Bunny, Drop, Heart, Knot, Seal, Thread, Twinkle } from "../_landing/art/kit";

/**
 * The moment a payment lands (design language: a mizuhiki knot when paid): the red thread tied
 * between the fan's heart and the creator's bunny, with the Paid seal. Used where a success screen
 * was a pill and a line (visual audit P2 #9). The thread draws, the knot ties and the seal stamps
 * down in turn, with one short tap of the phone (fan audit C-26); all of it is skipped when the
 * person asks for reduced motion.
 */
export function PaidKnot({ label }: { label: string }) {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Felt as the seal lands; a phone without vibration (or a desktop) simply ignores it.
    const t = window.setTimeout(() => navigator.vibrate?.(12), 900);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <svg className="paid-knot" viewBox="0 0 320 132" role="img" aria-label={label}>
      <Thread d="M18 96C70 70 110 112 160 92S250 66 302 92" className="paid-knot-thread" />
      <g className="paid-knot-tie"><Knot x={160} y={92} s={1.15} /></g>
      <Heart x={44} y={70} s={1.6} />
      <Drop x={14} y={18} s={0.42} bob={0.4} />
      <Bunny x={226} y={4} s={0.62} bob={0} />
      <Twinkle x={110} y={34} />
      <Twinkle x={206} y={26} delay={0.8} />
      <g className="paid-knot-seal"><Seal x={110} y={58} r={24} en="Paid" ja="支払済" rot={-10} /></g>
    </svg>
  );
}
