import type { ReactNode } from "react";
import "./art.css";

/**
 * The board's cast and props as SVG parts, drawn in a 100-unit box like the design canvas
 * (design/screens, public/art/v3landing-*.svg): the bunny with her red bow, the cat, the sprout and
 * the water drop, plus coins, the yuzu pocket, the red thread, the mizuhiki knot and hanko seals.
 * Every outline is about 2.5 px at the scene's own size, as on the board.
 */

export const C = {
  ink: "#2E2430", white: "#FFFFFF", washi: "#FBF6EE", washiDeep: "#EFE4D2",
  sakura: "#F4B6C2", sakuraLight: "#FBE3E8", matcha: "#BCDDB7", matchaLight: "#E6F2E3",
  fuji: "#CBC3EC", fujiLight: "#ECE8F8", yuzu: "#F6D98A", yuzuLight: "#FCF0CC",
  akane: "#D9434E", seal: "#B8323C", drop: "#D7EAF3", dropDeep: "#A9CFE2", sub: "#6E5A68", bolt: "#F2A23A",
} as const;

const OUTLINE = 2.5;

type Face = "happy" | "dots" | "wow";
type Pose = { x: number; y: number; s?: number; face?: Face; bob?: number; flip?: boolean; paw?: "left" | "right" | "both" | "none" };

/** A cheek-and-mouth face for a 100-unit character; `dy` moves it down for taller heads. */
function FaceParts({ kind, dy = 0 }: { kind: Face; dy?: number }) {
  const eyes = kind === "happy"
    ? <path d={`M30 ${60 + dy}q6-8 12 0M58 ${60 + dy}q6-8 12 0`} fill="none" stroke={C.ink} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" />
    : (
      <g>
        {[36, 64].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy={58 + dy} r={kind === "wow" ? 5.4 : 4.2} fill={C.ink} />
            <circle cx={cx + 1.6} cy={56.3 + dy} r={kind === "wow" ? 1.8 : 1.35} fill={C.white} />
          </g>
        ))}
      </g>
    );
  const mouth = kind === "dots"
    ? <path d={`M44 ${67 + dy}q6 6.5 12 0`} fill="none" stroke={C.ink} strokeWidth={3.4} strokeLinecap="round" />
    : (
      <g>
        <path d={`M43 ${65 + dy}q7 12 14 0z`} fill={C.ink} stroke={C.ink} strokeWidth={2.7} strokeLinejoin="round" />
        <path d={`M46.5 ${69.4 + dy}q3.5 3 7 0`} fill={C.sakura} />
      </g>
    );
  return (
    <g>
      {eyes}
      <ellipse cx={27} cy={67 + dy} rx={6.5} ry={4} fill={C.sakura} />
      <ellipse cx={73} cy={67 + dy} rx={6.5} ry={4} fill={C.sakura} />
      {mouth}
    </g>
  );
}

function Paws({ which, fill, sw, dy = 0 }: { which: Pose["paw"]; fill: string; sw: number; dy?: number }) {
  if (!which || which === "none") return null;
  return (
    <g>
      {(which === "left" || which === "both") && <ellipse cx={30} cy={84 + dy} rx={8} ry={6.5} fill={fill} stroke={C.ink} strokeWidth={sw} transform={`rotate(-20 30 ${84 + dy})`} />}
      {(which === "right" || which === "both") && <ellipse cx={70} cy={84 + dy} rx={8} ry={6.5} fill={fill} stroke={C.ink} strokeWidth={sw} transform={`rotate(20 70 ${84 + dy})`} />}
    </g>
  );
}

/** Places a 100-unit figure, with an optional gentle bob (CSS, stilled for reduced motion). */
function Figure({ x, y, s = 1, bob, flip, children }: Pose & { children: ReactNode }) {
  const inner = flip ? <g transform="translate(100 0) scale(-1 1)">{children}</g> : children;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {bob === undefined ? inner : <g className="art-bob" style={{ animationDelay: `${bob}s` }}>{inner}</g>}
    </g>
  );
}

/** The mascot: a white bunny with a red bow. */
export function Bunny(p: Pose & { bow?: boolean }) {
  const sw = OUTLINE / (p.s ?? 1);
  return (
    <Figure {...p}>
      <path d="M33 38C25 12 33 3 40 6s7 20 5 30z" fill={C.white} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M67 38C75 12 67 3 60 6s-7 20-5 30z" fill={C.white} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M37.5 30c.5-9 0-14 1.5-17M62.5 30c-.5-9 0-14-1.5-17" fill="none" stroke={C.sakuraLight} strokeWidth={4} strokeLinecap="round" />
      <ellipse cx={50} cy={61} rx={38} ry={30} fill={C.white} stroke={C.ink} strokeWidth={sw} />
      <FaceParts kind={p.face ?? "happy"} />
      {p.bow !== false && (
        <g>
          <path d="M63 31c-7-7-13-3-11 2s8 3 11-2zM63 31c7-7 13-3 11 2s-8 3-11-2z" fill={C.akane} stroke={C.ink} strokeWidth={sw * 0.8} strokeLinejoin="round" />
          <circle cx={63} cy={31} r={2.8} fill={C.akane} stroke={C.ink} strokeWidth={sw * 0.7} />
        </g>
      )}
      <Paws which={p.paw} fill={C.white} sw={sw} />
    </Figure>
  );
}

/** The yuzu cat. */
export function Cat(p: Pose) {
  const sw = OUTLINE / (p.s ?? 1);
  return (
    <Figure {...p}>
      <path d="M20 44L17 14l25 16z" fill={C.yuzuLight} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M80 44l3-30-25 16z" fill={C.yuzuLight} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M24 34l-1.5-11 9 6M76 34l1.5-11-9 6" fill={C.sakuraLight} />
      <ellipse cx={50} cy={60} rx={39} ry={31} fill={C.yuzuLight} stroke={C.ink} strokeWidth={sw} />
      <path d="M44 34q6 5 12 0" fill="none" stroke={C.yuzu} strokeWidth={4} strokeLinecap="round" />
      <FaceParts kind={p.face ?? "happy"} />
      <Paws which={p.paw} fill={C.yuzuLight} sw={sw} />
    </Figure>
  );
}

/** The sprout, a matcha friend with two leaves. */
export function Sprout(p: Pose) {
  const sw = OUTLINE / (p.s ?? 1);
  return (
    <Figure {...p}>
      <path d="M50 34V18" stroke={C.ink} strokeWidth={sw} strokeLinecap="round" />
      <path d="M50 22C44 8 26 8 24 16c7 8 18 10 26 6z" fill={C.matcha} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M50 18c5-12 21-13 24-5-6 8-17 9-24 5z" fill={C.matcha} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <ellipse cx={50} cy={63} rx={36} ry={30} fill={C.matchaLight} stroke={C.ink} strokeWidth={sw} />
      <FaceParts kind={p.face ?? "dots"} dy={2} />
      <Paws which={p.paw} fill={C.matchaLight} sw={sw} dy={2} />
    </Figure>
  );
}

/** The water drop. */
export function Drop(p: Pose) {
  const sw = OUTLINE / (p.s ?? 1);
  return (
    <Figure {...p}>
      <path d="M50 12C58 28 86 42 86 64C86 82 70 92 50 92C30 92 14 82 14 64C14 42 42 28 50 12z" fill={C.drop} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M30 52q3-9 10-14" fill="none" stroke={C.white} strokeWidth={4} strokeLinecap="round" />
      <FaceParts kind={p.face ?? "dots"} dy={6} />
      <Paws which={p.paw} fill={C.drop} sw={sw} dy={4} />
    </Figure>
  );
}

/** A small helper robot for apps and agents, drawn in the same sticker style. */
export function Bot(p: Pose) {
  const sw = OUTLINE / (p.s ?? 1);
  return (
    <Figure {...p}>
      <path d="M50 24V10" stroke={C.ink} strokeWidth={sw} strokeLinecap="round" />
      <circle cx={50} cy={9} r={5} fill={C.akane} stroke={C.ink} strokeWidth={sw} />
      <rect x={14} y={24} width={72} height={64} rx={22} fill={C.fujiLight} stroke={C.ink} strokeWidth={sw} />
      <rect x={6} y={46} width={9} height={20} rx={4} fill={C.fuji} stroke={C.ink} strokeWidth={sw} />
      <rect x={85} y={46} width={9} height={20} rx={4} fill={C.fuji} stroke={C.ink} strokeWidth={sw} />
      <FaceParts kind={p.face ?? "dots"} dy={0} />
    </Figure>
  );
}

/** A coin; `label` is a short word or number on its face. */
export function Coin({ x, y, r = 14, label, fill = C.yuzu, className }: { x: number; y: number; r?: number; label?: string; fill?: string; className?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}><g className={className}>
      <circle r={r} fill={fill} stroke={C.ink} strokeWidth={OUTLINE} />
      <circle r={r - 4.5} fill="none" stroke={C.ink} strokeWidth={1.2} strokeDasharray="2.5 3" opacity={0.55} />
      {label
        ? <text y={r * 0.3} textAnchor="middle" className="art-text" fill={C.ink} fontSize={label.length > 2 ? r * 0.62 : r * 0.9}>{label}</text>
        : <path d={`M${-r * 0.32} 0l${r * 0.22} ${r * 0.24} ${r * 0.42}-${r * 0.48}`} fill="none" stroke={C.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
    </g></g>
  );
}

/** The yuzu pocket (the purse with a lock) from the landing hero, 80 units wide. */
export function Pocket({ x, y, s = 1, lock = true }: { x: number; y: number; s?: number; lock?: boolean }) {
  const sw = OUTLINE / s;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M8 26Q40 10 72 26l4 30a12 12 0 01-12 13H16A12 12 0 014 56z" fill={C.yuzu} stroke={C.ink} strokeWidth={sw} strokeLinejoin="round" />
      <path d="M10 26q30-14 60 0" fill="none" stroke={C.ink} strokeWidth={sw * 1.15} strokeLinecap="round" />
      <path d="M14 34q26 8 52 0" fill="none" stroke={C.ink} strokeWidth={sw * 0.6} strokeDasharray="3 4" opacity={0.5} />
      {lock && (
        <g>
          <path d="M33 40v-6a7 7 0 0114 0v6" fill="none" stroke={C.ink} strokeWidth={sw * 1.1} strokeLinecap="round" />
          <rect x={28} y={39} width={24} height={19} rx={5} fill={C.white} stroke={C.ink} strokeWidth={sw} />
          <circle cx={40} cy={47} r={2.6} fill={C.ink} />
          <path d="M40 48v5" stroke={C.ink} strokeWidth={sw} strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}

/** The mizuhiki knot that ties a deal, in akane red. */
export function Knot({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke={C.akane} strokeWidth={2.6 / s} strokeLinecap="round" strokeLinejoin="round">
      <path d="M-4 0c-10-12-24-6-20 4s16 4 20-4" />
      <path d="M4 0c10-12 24-6 20 4s-16 4-20-4" />
      <path d="M-4 0c-2 10 2 14 4 14s6-4 4-14" />
      <path d="M-4 0q4-6 8 0" />
      <path d="M-2 13l-8 9M2 13l8 9" />
    </g>
  );
}

/** The red thread. */
export function Thread({ d, className, dashed }: { d: string; className?: string; dashed?: boolean }) {
  return <path d={d} className={className} fill="none" stroke={C.akane} strokeWidth={4} strokeLinecap="round" strokeDasharray={dashed ? "2 9" : undefined} />;
}

/** A five-point star sticker. */
export function Star({ x, y, s = 1, fill = C.yuzuLight }: { x: number; y: number; s?: number; fill?: string }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 -11l4 9 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z" fill={fill} stroke={C.ink} strokeWidth={2 / s} strokeLinejoin="round" />;
}

/** A twinkle cross that breathes. */
export function Twinkle({ x, y, delay = 0 }: { x: number; y: number; delay?: number }) {
  return <path transform={`translate(${x} ${y})`} className="art-twinkle" style={{ animationDelay: `${delay}s` }} d="M0 -7v14M-7 0h14" stroke={C.ink} strokeWidth={2.2} strokeLinecap="round" />;
}

/** A small heart. */
export function Heart({ x, y, s = 1, fill = C.sakura, className }: { x: number; y: number; s?: number; fill?: string; className?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}><g className={className}>
      <path transform={`scale(${s})`} d="M0 6C-9 -1 -11 -6 -8 -9.5S-2 -11 0 -6.5C2 -11 5 -12 8 -9.5S9 -1 0 6z" fill={fill} stroke={C.ink} strokeWidth={2 / s} strokeLinejoin="round" />
    </g></g>
  );
}

/** A red hanko seal: an English word over its Japanese, double-ringed. */
export function Seal({ x, y, r = 30, en, ja, rot = -8 }: { x: number; y: number; r?: number; en: string; ja: string; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <circle r={r} fill={C.white} stroke={C.seal} strokeWidth={2.5} />
      <circle r={r - 4.5} fill="none" stroke={C.seal} strokeWidth={1.4} />
      <text y={-1} textAnchor="middle" className="art-text" fill={C.seal} fontSize={en.length > 6 ? r * 0.34 : r * 0.42}>{en}</text>
      <text y={r * 0.5} textAnchor="middle" className="art-text-ja" fill={C.seal} fontSize={r * 0.36}>{ja}</text>
    </g>
  );
}

/** A sticker card: a rounded panel with the board's solid drop shadow. */
export function Card({ x, y, w, h, r = 16, fill = C.white, shadow = 4, rot, children }: { x: number; y: number; w: number; h: number; r?: number; fill?: string; shadow?: number; rot?: number; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})${rot ? ` rotate(${rot} ${w / 2} ${h / 2})` : ""}`}>
      {shadow > 0 && <rect y={shadow} width={w} height={h} rx={r} fill={C.ink} />}
      <rect width={w} height={h} rx={r} fill={fill} stroke={C.ink} strokeWidth={OUTLINE} />
      {children}
    </g>
  );
}

/** A small label pill. */
export function Pill({ x, y, w, text, fill = C.white, size = 12 }: { x: number; y: number; w: number; text: string; fill?: string; size?: number }) {
  const h = size * 2;
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={h} rx={h / 2} fill={fill} stroke={C.ink} strokeWidth={2} />
      <text x={w / 2} y={h / 2 + size * 0.36} textAnchor="middle" className="art-text" fill={C.ink} fontSize={size}>{text}</text>
    </g>
  );
}

/**
 * A scene: a sticker board with a seigaiha wave pattern, sized by its viewBox and scaled to fit.
 * The label says what the picture shows; `id` keeps the pattern's id unique on the page.
 */
export function Scene({ id, label, w = 560, h = 380, fill = C.white, wave = C.sakuraLight, className, children }: {
  id: string; label: string; w?: number; h?: number; fill?: string; wave?: string; className?: string; children: ReactNode;
}) {
  return (
    <svg className={`art-scene${className ? ` ${className}` : ""}`} viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label} data-art={id}>
      <defs>
        <pattern id={`${id}-wave`} width="40" height="20" patternUnits="userSpaceOnUse">
          <g fill="none" stroke={wave} strokeWidth="2">
            <path d="M0 20a20 20 0 0140 0M8 20a12 12 0 0124 0M15 20a5 5 0 0110 0" />
            <path d="M-20 10a20 20 0 0140 0M-12 10a12 12 0 0124 0M20 10a20 20 0 0140 0M28 10a12 12 0 0124 0" />
          </g>
        </pattern>
      </defs>
      <rect x={6} y={10} width={w - 12} height={h - 16} rx={30} fill={C.ink} />
      <rect x={6} y={4} width={w - 12} height={h - 16} rx={30} fill={fill} stroke={C.ink} strokeWidth={OUTLINE} />
      <rect x={6} y={4} width={w - 12} height={h - 16} rx={30} fill={`url(#${id}-wave)`} opacity={0.9} />
      {children}
    </svg>
  );
}
