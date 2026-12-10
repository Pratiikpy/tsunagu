/**
 * The red thread (design boards V3Page, V3Held, V3Filled): one bead per place in a group order,
 * coloured once someone's money is held, tied in rows of ten. Drawn from numbers only.
 */
const COLORS = ["#F4B6C2", "#F6D98A", "#BCDDB7", "#CBC3EC"];
const PER_ROW = 10;
const STEP = 30;
const ROW = 26;
/** Very large orders would make a tall wall of beads; past this the thread shows a summary row. */
const MAX_BEADS = 60;
const KNOT = 26;

/** `tied`: the order filled, and the thread is tied in a mizuhiki knot. `cut`: it closed short. */
export function Thread({ joined, target, you, ending }: { joined: number; target: number; you?: number; ending?: "tied" | "cut" }) {
  const shown = Math.min(target, MAX_BEADS);
  const filled = Math.min(joined, shown);
  const rows = Math.ceil(shown / PER_ROW);
  // As wide as its beads, so a short thread lines up with the words beside it (visual audit P3 #31).
  const width = Math.min(shown, PER_ROW) * STEP;
  const knot = ending === "tied" ? KNOT : 0;
  const height = rows * ROW + knot;
  const lastRowY = (rows - 1) * ROW + 13;
  const cutFrom = ending === "cut" && filled > 0 && filled < shown ? filled - 1 : -1;
  return (
    <svg role="img" aria-label={`${joined} of ${target} places linked${you ? `, and you are number ${you}` : ""}`} width={width} height={height}
      viewBox={`0 0 ${width} ${height}`} className="thread" style={{ maxWidth: "100%", height: "auto", overflow: "visible", alignSelf: "flex-start" }}>
      {Array.from({ length: rows }, (_, r) => {
        const inRow = Math.min(PER_ROW, Math.max(0, filled - r * PER_ROW));
        return inRow > 1 ? <path key={`t${r}`} d={`M15 ${r * ROW + 13}h${(inRow - 1) * STEP}`} stroke="#D9434E" strokeWidth={2.6} strokeLinecap="round" fill="none" /> : null;
      })}
      {knot > 0 && (
        <g fill="none" stroke="#D9434E" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
          <path d={`M15 ${lastRowY + 10}q0 ${KNOT - 4} ${width / 2 - 15} ${KNOT - 4}t${width / 2 - 15} -${KNOT - 4}`} />
          <path d={`M${width / 2} ${lastRowY + KNOT + 6}c-6 -9 -16 -9 -14 -1s10 5 14 1zM${width / 2} ${lastRowY + KNOT + 6}c6 -9 16 -9 14 -1s-10 5 -14 1z`} fill="#FBF6EE" />
          <path d={`M${width / 2 - 3} ${lastRowY + KNOT + 8}l-6 10M${width / 2 + 3} ${lastRowY + KNOT + 8}l6 10`} />
        </g>
      )}
      {cutFrom >= 0 && (cutFrom % PER_ROW) < PER_ROW - 1 && (
        <path d={`M${(cutFrom % PER_ROW) * STEP + 27} ${Math.floor(cutFrom / PER_ROW) * ROW + 13}h${(PER_ROW - 1 - (cutFrom % PER_ROW)) * STEP - 12}`}
          stroke="#D9434E" strokeWidth={2} strokeDasharray="4 5" strokeLinecap="round" fill="none" opacity={0.7} />
      )}
      {Array.from({ length: shown }, (_, i) => {
        const cx = (i % PER_ROW) * STEP + 15;
        const cy = Math.floor(i / PER_ROW) * ROW + 13;
        if (i >= filled) return <circle key={i} cx={cx} cy={cy} r={10} fill="#FBF6EE" stroke="#2E2430" strokeWidth={1.6} strokeDasharray="3 4" opacity={0.4} />;
        return (
          <g key={i}>
            <circle cx={cx} cy={cy} r={10.5} fill={COLORS[i % COLORS.length]} stroke="#2E2430" strokeWidth={1.8} />
            <circle cx={cx - 3.5} cy={cy} r={1.5} fill="#2E2430" /><circle cx={cx + 3.5} cy={cy} r={1.5} fill="#2E2430" />
            {you === i + 1 && <circle cx={cx} cy={cy} r={14} fill="none" stroke="#D9434E" strokeWidth={2.4} />}
          </g>
        );
      })}
    </svg>
  );
}
