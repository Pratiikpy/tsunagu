import type { EarningKind } from "@tsunagu/core";
import { ICONS as DB } from "../_boards/S_DeskBuilder";
import { ICONS as LD } from "../_boards/V3Landing";
import { LINK_ICON } from "./linkIcons";

/**
 * One line icon per kind of block, each kind its own (a goal's star, a story's film, a club's badge,
 * an app's robot), used by the builders and the add-a-block list alike (boards S_DeskBuilder and V3Landing), drawn 24 units square in
 * ink, so a row, a tile or a legend can show what a block or a payment was.
 */
export const BLOCK_ICON = {
  group_order: DB[11] as string,
  goal: DB[23] as string,
  tip: DB[14] as string,
  unlock: DB[17] as string,
  metered: LD[17] as string,
  shop_item: LD[15] as string,
  membership: LD[29] as string,
  ask: DB[20] as string,
  api_access: LD[40] as string,
  link: LINK_ICON.link,
} as const;

export type BlockKind = keyof typeof BLOCK_ICON;

/** The icon for each kind of earning on the money screens. */
export const KIND_ICON: Readonly<Record<EarningKind, string>> = {
  orders: BLOCK_ICON.group_order, treats: BLOCK_ICON.tip, unlocks: BLOCK_ICON.unlock, shop: BLOCK_ICON.shop_item,
  clubs: BLOCK_ICON.membership, questions: BLOCK_ICON.ask, other: LD[22] as string,
};
