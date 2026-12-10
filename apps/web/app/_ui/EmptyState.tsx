import Link from "next/link";
import { Bunny, Cat, Coin, Heart, Sprout, Star, Thread } from "../_landing/art/kit";

type Cast = "parcel" | "coins" | "club";

/** A small scene for an empty list, from the board's own cast (ADR-109's kit). */
function EmptyArt({ cast }: { cast: Cast }) {
  return (
    <svg className="empty-art" viewBox="0 0 220 96" aria-hidden="true">
      <Thread d="M6 84C60 70 110 92 214 78" dashed />
      {cast === "parcel" && <>
        <Cat x={22} y={22} s={0.58} bob={0} />
        <g transform="translate(110 42)"><rect width="46" height="38" rx="6" fill="#FCF0CC" stroke="#2E2430" strokeWidth="2.4" /><path d="M0 12h46M23 0v38" stroke="#D9434E" strokeWidth="2.4" /></g>
        <Star x={182} y={30} s={0.9} />
      </>}
      {cast === "coins" && <>
        <Sprout x={20} y={30} s={0.5} bob={0.3} />
        <Coin x={116} y={56} r={14} label="C" />
        <Coin x={146} y={44} r={11} label="C" />
        <Bunny x={160} y={6} s={0.55} bob={0} />
      </>}
      {cast === "club" && <>
        <Bunny x={24} y={10} s={0.6} bob={0} />
        <Heart x={120} y={46} s={1.5} />
        <Cat x={146} y={22} s={0.56} bob={0.5} flip />
      </>}
    </svg>
  );
}

/**
 * An empty list as the creator page's own empty state does it (visual audit P2 #25): a small scene,
 * one line, and the next thing to do, instead of a paragraph of grey text in a large box.
 */
export function EmptyState({ cast, title, line, action, testId }: { cast: Cast; title: string; line: string; action?: { href: string; label: string }; testId?: string }) {
  return (
    <div className="empty-state" data-testid={testId}>
      <EmptyArt cast={cast} />
      <strong className="display">{title}</strong>
      <p>{line}</p>
      {action && <Link href={action.href} className="btn second plain empty-action press">{action.label}</Link>}
    </div>
  );
}
