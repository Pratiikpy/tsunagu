import { ICONS as WALL } from "../_boards/V3Wall";
import { plainArt, Svg } from "./Svg";

/** Supporter avatars from the wall board (V3Wall), picked by name so a supporter keeps the same one. */
const MASCOTS = [WALL[4], WALL[6], WALL[7], WALL[8]].map(plainArt);

function nameHash(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function mascotFor(name: string): string {
  return MASCOTS[nameHash(name) % MASCOTS.length] as string;
}

/** The round faces of the supporters board (C_Supporters), one fill per person, picked by name. */
const FACE_FILLS = ["#BCDDB7", "#F6D98A", "#CBC3EC", "#FBE3E8", "#E6F2E3", "#F4B6C2"];

export function RoundFace({ name, size = 34 }: { name: string; size?: number }) {
  const fill = FACE_FILLS[nameHash(name) % FACE_FILLS.length];
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 34 34" style={{ flexShrink: 0 }}>
      <circle cx="17" cy="17" r="15" fill={fill} stroke="#2E2430" strokeWidth="2" />
      <circle cx="12.5" cy="16" r="2" fill="#2E2430" /><circle cx="21.5" cy="16" r="2" fill="#2E2430" />
      <path d="M14 21q3 3 6 0" fill="none" stroke="#2E2430" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** A supporter's face: the same mascot on the wall, the supporters list and anywhere else. */
export function SupporterFace({ name }: { name: string }) {
  return <Svg svg={mascotFor(name)} />;
}
