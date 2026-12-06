import type { Avatar } from "@tsunagu/core";
import { ICONS as PAGE } from "../_boards/V3Page";
import { ICONS as WALL } from "../_boards/V3Wall";
import { plainArt, Svg } from "./Svg";

/** The characters a creator can be (board V3Page's bunny, and the mascots of board V3Wall). */
const ART: Record<Avatar, string> = {
  bunny: plainArt(PAGE[1] as string),
  mochi: plainArt(WALL[4] as string),
  cat: plainArt(WALL[6] as string),
  sprout: plainArt(WALL[7] as string),
  drop: plainArt(WALL[8] as string),
};

export const AVATAR_NAMES: Record<Avatar, string> = { bunny: "Bunny", mochi: "Mochi", cat: "Cat", sprout: "Sprout", drop: "Drop" };

/** A creator's picture: the character they picked, in the page's round frame. */
export function CreatorAvatar({ avatar, label, size }: { avatar: Avatar; label: string; size?: "small" }) {
  return (
    <div className={`avatar avatar-${avatar}${size ? ` ${size}` : ""}`}>
      <Svg svg={ART[avatar]} label={label} />
    </div>
  );
}

/** Only the drawing, for pickers and rows that bring their own frame. */
export function avatarArt(avatar: Avatar): string {
  return ART[avatar];
}
