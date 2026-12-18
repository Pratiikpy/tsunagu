import { Bunny, C, Cat, Drop, Knot, Sprout } from "../_landing/art/kit";

/** The four characters side by side, with the knot between them: also the source of tsunagu-cast.png. */
export function Cast({ id }: { id?: string }) {
  return (
    <svg id={id} viewBox="0 0 520 150" role="img" aria-label="The Tsunagu characters: the bunny with her red bow, the cat, the sprout and the water drop" className="brand-cast">
      <Bunny x={10} y={20} s={1.15} paw="both" />
      <Cat x={140} y={30} s={1.05} face="dots" />
      <Knot x={262} y={70} s={1.3} />
      <Sprout x={300} y={36} s={1} />
      <Drop x={410} y={34} s={1} face="wow" />
      <path d="M20 140H500" stroke={C.ink} strokeWidth={2} strokeLinecap="round" opacity={0.15} />
    </svg>
  );
}
