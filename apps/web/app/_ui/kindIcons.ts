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

/** Tools that aren't blocks on the page, drawn the same way: a bill for a client, and a shared tab with friends. */
export const TOOL_ICON = {
  invoice: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><path d="M6 3.5h9l3 3v14H6z"/><path d="M15 3.5v3h3"/><path d="M9 11h6M9 14.5h6M9 18h3.5"/></svg>',
  settle: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0"><circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9.5" r="2.5"/><path d="M3 19c.6-3.2 2.6-5 5-5s4.4 1.8 5 5"/><path d="M13.5 15.2c.9-.8 1.9-1.2 3-1.2 2 0 3.6 1.5 4 4"/></svg>',
} as const;

/** The icon for each kind of earning on the money screens. */
export const KIND_ICON: Readonly<Record<EarningKind, string>> = {
  orders: BLOCK_ICON.group_order, treats: BLOCK_ICON.tip, unlocks: BLOCK_ICON.unlock, shop: BLOCK_ICON.shop_item,
  clubs: BLOCK_ICON.membership, questions: BLOCK_ICON.ask, other: LD[22] as string,
};
